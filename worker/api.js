// The endpoint that counts a view or click. The contact form's is in contact.ts.
import { log } from './log.js';
import { stats } from './stats.js';

const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|facebookexternalhit|curl|wget|python|httpclient/i;

const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Strict-Transport-Security': 'max-age=63072000' };

const nothing = () => new Response(null, { status: 204, headers: SAFE });

const clean = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Accepts only small JSON posts sent by this site's own pages. Returns why anything else was refused. */
async function read(request, limiter) {
  const url = new URL(request.url);
  if (request.method !== 'POST') return { refused: 'Wrong method', status: 405 };
  if (request.headers.get('Origin') !== url.origin) return { refused: 'Foreign origin', status: 403 };
  const ip = request.headers.get('CF-Connecting-IP') ?? '';
  if (limiter && !(await limiter.limit({ key: `track:${ip}` })).success) return { refused: 'Rate limited', status: 429 };
  // Checked before reading, so a huge body is never loaded.
  const length = Number(request.headers.get('Content-Length'));
  if (!(length > 0 && length <= 4096)) return { refused: 'Body missing or too large', status: 413 };
  try { return { body: JSON.parse(await request.text()) ?? {}, ip, url }; } catch { return { refused: 'Not JSON', status: 400 }; }
}

export async function track(request, env, ctx) {
  const input = await read(request, env.LIMITER);
  if (input.refused) {
    log(request, env, ctx, `Tracking refused: ${input.refused}`, input.status);
    // Same answer as success, so the endpoint tells a prober nothing.
    return nothing();
  }

  const { body, ip, url } = input;
  const agent = request.headers.get('User-Agent') ?? '';
  const bot = BOTS.test(agent) || body.auto === true;
  const path = clean(body.path, 100);
  if (!path.startsWith('/')) return nothing();

  let entry;
  if (bot) {
    if (body.kind !== 'view') return nothing();
    entry = { kind: 'bot', name: clean(agent.match(BOTS)?.[0] ?? 'automated browser', 40).toLowerCase() };
  } else if (body.kind === 'view') {
    let referrer = '';
    try {
      const host = new URL(body.referrer).hostname;
      if (host !== url.hostname) referrer = host.slice(0, 100);
    } catch { /* no referrer */ }
    const device = /ipad|tablet/i.test(agent) ? 'Tablet' : /mobi|android/i.test(agent) ? 'Phone' : 'Computer';
    entry = { kind: 'view', name: path, visitor: { key: `${ip}|${agent}`, referrer, country: request.cf?.country ?? 'Unknown', device } };
  } else if (body.kind === 'click' || body.kind === 'event') {
    const name = clean(body.name, 140);
    if (!name) return nothing();
    entry = { kind: body.kind, name };
  } else {
    return nothing();
  }

  ctx.waitUntil(stats(env).record(entry).catch(() => log(request, env, ctx, 'Statistics write failed', 500, 'error')));
  return nothing();
}
