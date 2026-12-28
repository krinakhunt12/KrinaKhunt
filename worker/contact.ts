// POST /api/contact: checks the message and its Turnstile token, then emails it through Cloudflare Email Routing.
import { TURNSTILE_ACTION, cleanLine, validateContact, type ContactErrors } from '../src/lib/contact.ts';
import { contactEmail, type Palette } from './email.ts';
import { log } from './log.js';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
// Room for a 5000-character message in any language, and nothing much bigger.
const MAX_BYTES = 32 * 1024;

export type ContactEnv = {
  CONTACT_EMAIL?: { send(message: object): Promise<unknown> };
  CONTACT_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  TURNSTILE_SECRET_KEY?: string;
  /** The older name for the same secret, still accepted so an existing setup keeps working. */
  NEXT_PUBLIC_TURNSTILE_SECRET_KEY?: string;
  FROM_EMAIL?: string;
  DESTINATION_EMAIL?: string;
  /** One origin, or several separated by commas. */
  ALLOWED_ORIGIN?: string;
  DATADOG_API_KEY?: string;
  DATADOG_SITE?: string;
};

type Context = { waitUntil(promise: Promise<unknown>): void };
type Site = { palette: () => Promise<Palette>; blocked: () => Promise<unknown> };
type Verdict = { success?: boolean; hostname?: string; action?: string; 'error-codes'?: string[]; metadata?: { result_with_testing_key?: boolean } };

const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Strict-Transport-Security': 'max-age=63072000' };

const respond = (status: number, body: object, extra?: Record<string, string>) => Response.json(body, { status, headers: { ...HEADERS, ...extra } });
const fail = (status: number, code: string, message: string, fields?: ContactErrors, extra?: Record<string, string>) =>
  respond(status, { ok: false, error: { code, message, fields } }, extra);

const UNAVAILABLE = 'The form is not available right now. Please email instead.';
const NOT_VERIFIED = 'The security check did not pass. Please complete it again and resend.';

/** Reads at most MAX_BYTES, whatever the request says about its own length. */
async function readLimited(request: Request): Promise<string | null> {
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Blob(chunks as BlobPart[]).text();
}

export async function contact(request: Request, env: ContactEnv, ctx: Context, site: Site): Promise<Response> {
  // Events only: never the message, addresses, tokens or keys.
  const note = (event: string, status: number, level = 'warn') => log(request, env, ctx, event, status, level);
  const refuse = (status: number, code: string, message: string, fields?: ContactErrors, extra?: Record<string, string>) => {
    note(`Contact refused: ${code}`, status);
    return fail(status, code, message, fields, extra);
  };

  try {
    const url = new URL(request.url);
    // The form and this endpoint share an origin, so no CORS headers are ever sent.
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...HEADERS, Allow: 'POST, OPTIONS' } });
    if (request.method !== 'POST') return refuse(405, 'METHOD', 'Use POST.', undefined, { Allow: 'POST, OPTIONS' });

    const allowed = (env.ALLOWED_ORIGIN || 'https://krinakhunt.in').split(',').map(o => o.trim().replace(/\/$/, '')).filter(Boolean);
    const origin = request.headers.get('Origin') ?? '';
    if (!allowed.includes(origin)) return refuse(403, 'ORIGIN', 'This request was not accepted.');
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return refuse(415, 'CONTENT_TYPE', 'Send JSON.');

    const ip = request.headers.get('CF-Connecting-IP') ?? '';
    if (env.CONTACT_LIMITER && !(await env.CONTACT_LIMITER.limit({ key: `contact:${ip}` })).success) {
      return refuse(429, 'RATE_LIMITED', 'Too many messages. Wait a minute, then try again.', undefined, { 'Retry-After': '60' });
    }

    const raw = await readLimited(request);
    if (raw === null) return refuse(413, 'TOO_LARGE', 'That message is too large.');
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
    } catch {
      return refuse(400, 'BAD_JSON', 'The request could not be read.');
    }

    // The hidden box people never see. Answer as if it worked, so a bot learns nothing.
    if (body.botcheck) {
      note('Contact honeypot filled', 200);
      return respond(200, { ok: true });
    }

    const { values, errors } = validateContact(body);
    if (Object.keys(errors).length) return refuse(422, 'VALIDATION', 'Check the highlighted fields.', errors);

    // Checked before the token is spent.
    const secret = env.TURNSTILE_SECRET_KEY || env.NEXT_PUBLIC_TURNSTILE_SECRET_KEY;
    const missing = [!secret && 'TURNSTILE_SECRET_KEY', !env.CONTACT_EMAIL && 'CONTACT_EMAIL', !env.DESTINATION_EMAIL && 'DESTINATION_EMAIL'].filter(Boolean);
    if (!secret || !env.CONTACT_EMAIL || !env.DESTINATION_EMAIL) {
      note(`Contact form is not set up: ${missing.join(', ')}`, 503, 'error');
      return fail(503, 'UNAVAILABLE', UNAVAILABLE);
    }

    const token = typeof body.token === 'string' ? body.token : '';
    if (!token || token.length > 2048) return refuse(400, 'VERIFICATION', 'Complete the security check, then send again.');

    const verdict: Verdict | null = await fetch(SITEVERIFY, {
      method: 'POST',
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(10_000),
    }).then(r => (r.ok ? (r.json() as Promise<Verdict>) : null)).catch(() => null);
    if (!verdict) {
      note('Turnstile unreachable', 503, 'error');
      return fail(503, 'VERIFICATION_UNAVAILABLE', 'The security check could not be completed. Please try again.');
    }

    // Cloudflare's test keys answer for "example.com" with no action. Allowed only when running on this computer.
    const testing = verdict.metadata?.result_with_testing_key === true && ['localhost', '127.0.0.1'].includes(url.hostname);
    const hosts = allowed.map(o => URL.parse(o)?.hostname);
    const reason = !verdict.success
      ? (verdict['error-codes'] ?? ['refused']).join(', ')
      : testing ? ''
        : !hosts.includes(verdict.hostname) ? 'wrong hostname'
          : verdict.action !== TURNSTILE_ACTION ? 'wrong action' : '';
    if (reason) {
      note(`Turnstile failed: ${reason}`, 403);
      ctx.waitUntil(site.blocked().catch(() => {}));
      return fail(403, 'VERIFICATION', NOT_VERIFIED);
    }

    const mail = contactEmail({ ...values, topic: cleanLine(body.topic).slice(0, 40), sentAt: new Date() }, await site.palette());
    try {
      await env.CONTACT_EMAIL.send({
        from: { email: env.FROM_EMAIL || 'contact@krinakhunt.in', name: 'krinakhunt.in contact form' },
        to: env.DESTINATION_EMAIL,
        replyTo: { email: values.email, name: values.name },
        ...mail,
      });
    } catch (error) {
      // The code only: Cloudflare's error text can contain addresses.
      note(`Contact email failed: ${(error as { code?: string }).code ?? 'unknown'}`, 502, 'error');
      return fail(502, 'DELIVERY', 'Your message could not be delivered. Please try again, or email instead.');
    }

    return respond(200, { ok: true });
  } catch {
    note('Contact endpoint error', 500, 'error');
    return fail(500, 'SERVER', UNAVAILABLE);
  }
}
