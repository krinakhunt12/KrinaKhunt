// The private /admin panel: who may see it and what each address does. The HTML is in views.js.
import turnstile from '../src/data/turnstile.json';
import { accessAllowed } from './access.js';
import { account, checkLogin, endSession, signedIn, signedLink, startSession, validLink, visitorKey } from './auth.js';
import { log } from './log.js';
import { decrypt, encrypt } from './secure.js';
import { stats } from './stats.js';
import { checks } from './checks.js';
import { currentTheme, forgetTheme, paletteById } from './theme.js';
import { verifyTurnstile } from './turnstile.ts';
import { AUDIT_SIZE, PAGES, RANGES, loginPage, panel, setupPage } from './views.js';

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  // no-transform stops Cloudflare adding its analytics script, which the policy below would only block.
  'Cache-Control': 'no-store, no-transform',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  // Not "no-referrer", which would also blank the Origin header that the forms are checked by.
  'Referrer-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=63072000',
};
// The only page that runs a script, and only Cloudflare's security check.
const LOGIN_CSP = `${HEADERS['Content-Security-Policy']}; script-src https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com`;

/** One wording for every failed sign-in, so nothing tells an attacker which part was wrong. The audit log has the reason. */
const FAILED = 'Sign-in failed. Check your details and try again.';

const redirect = (cookie, to = '/admin') => new Response(null, { status: 303, headers: { Location: to, 'Cache-Control': 'no-store', ...(cookie && { 'Set-Cookie': cookie }) } });

const turnstileSecret = env => env.TURNSTILE_SECRET_KEY || env.NEXT_PUBLIC_TURNSTILE_SECRET_KEY;

async function signInPage(env, error = '', status = 200) {
  const siteKey = turnstileSecret(env) ? env.TURNSTILE_SITE_KEY || turnstile.siteKey : '';
  return new Response(loginPage(await currentTheme(env), error, siteKey), { status, headers: { ...HEADERS, 'Content-Security-Policy': LOGIN_CSP } });
}

/** Writes to the audit log after the reply. Addresses are only ever stored encrypted. */
function audit(request, env, ctx, event, detail = '', failed = false) {
  const write = async () => {
    const data = env.DATA_KEY
      ? await encrypt(env.DATA_KEY, {
        who: `${request.headers.get('CF-Connecting-IP') ?? 'unknown'} (${request.cf?.country ?? '??'})`,
        detail: [detail, (request.headers.get('User-Agent') ?? '').slice(0, 120)].filter(Boolean).join(' · '),
      })
      : JSON.stringify({ who: request.cf?.country ?? '', detail });
    await stats(env).addAudit(event, failed, data);
  };
  ctx.waitUntil(write().catch(() => log(request, env, ctx, 'Audit write failed', 500, 'error')));
}

async function auditEntries(env, number) {
  const { rows, total } = await stats(env).auditPage(number, AUDIT_SIZE);
  const entries = await Promise.all(rows.map(async row => {
    const sealed = row.data.startsWith('v1.');
    const data = sealed ? env.DATA_KEY && await decrypt(env.DATA_KEY, row.data) : JSON.parse(row.data);
    return { at: row.at, event: row.event, failed: row.failed, who: data?.who ?? '', detail: data ? data.detail ?? '' : 'Cannot be read with the current DATA_KEY' };
  }));
  return { entries, total };
}

/** A form posted by one of this panel's own pages, and nothing else. */
async function form(request, url) {
  const length = Number(request.headers.get('Content-Length'));
  // Room for a Turnstile token, which is up to 2048 characters.
  if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin || !(length >= 0 && length <= 8192)) return null;
  return request.formData().catch(() => new FormData());
}

async function login(request, env, ctx, url, data) {
  const refuse = reason => {
    log(request, env, ctx, `Admin login failed: ${reason}`, 401);
    return signInPage(env, FAILED, 401);
  };
  const who = await visitorKey(request);
  // Not written to the audit log: a flood would be nothing but these.
  const limited = env.LOGIN_LIMITER && !(await env.LOGIN_LIMITER.limit({ key: `login:${who}` })).success;
  if (limited) return refuse('rate limited');

  const failed = reason => {
    audit(request, env, ctx, 'Sign-in failed', reason, true);
    return refuse(reason);
  };
  if (await stats(env).lockedOut(who)) return failed('locked out');
  const secret = turnstileSecret(env);
  if (secret) {
    const reason = await verifyTurnstile({ secret, token: String(data.get('cf-turnstile-response') ?? ''), ip: request.headers.get('CF-Connecting-IP') ?? '', url, hosts: [url.hostname], action: 'admin_login' });
    // Refused when Cloudflare cannot be asked, too: better closed than open.
    if (reason !== '') return failed(`security check: ${reason ?? 'unreachable'}`);
  }
  if (!(await checkLogin(env, String(data.get('email') ?? ''), String(data.get('password') ?? '')))) {
    await stats(env).failedLogin(who);
    return failed('wrong email or password');
  }
  await stats(env).clearLogins(who);
  log(request, env, ctx, 'Admin signed in', 303, 'info');
  audit(request, env, ctx, 'Signed in');
  return redirect(await startSession(env));
}

/** A spreadsheet would run a cell starting with = + - or @, and these names come from visitors. */
const cell = value => `"${String(value).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;

function csv(report, days) {
  const rows = [['list', 'name', 'count']];
  for (const list of ['pages', 'clicks', 'events', 'referrers', 'countries', 'devices', 'bots']) {
    for (const row of report[list]) rows.push([list, row.name, row.n]);
  }
  for (const row of report.daily) rows.push([`daily ${row.kind}`, row.day, row.n]);
  return new Response(rows.map(r => r.map(cell).join(',')).join('\r\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="stats-${days}-days.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

export async function admin(request, env, ctx) {
  if (!(await accessAllowed(request, env))) {
    log(request, env, ctx, 'Admin blocked: no valid Cloudflare Access token', 403);
    return new Response('Refused.', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!account(env)) {
    const values = [
      { symbol: 'Em', name: 'ADMIN_EMAIL', set: Boolean(env.ADMIN_EMAIL?.trim()) },
      { symbol: 'Pw', name: 'ADMIN_PASSWORD', set: Boolean(env.ADMIN_PASSWORD || env.STATS_PASSWORD) },
    ];
    return new Response(setupPage(await currentTheme(env), values), { status: 503, headers: HEADERS });
  }

  const url = new URL(request.url);
  const asked = Number(url.searchParams.get('days'));
  const days = RANGES.includes(asked) ? asked : 7;

  if (request.method === 'POST') {
    const data = await form(request, url);
    if (url.pathname === '/admin/login') return data ? login(request, env, ctx, url, data) : signInPage(env, FAILED, 401);
    if (!data) {
      log(request, env, ctx, 'Admin request refused', 403);
      audit(request, env, ctx, 'Request refused', url.pathname.slice(0, 80), true);
      return new Response('Refused.', { status: 403 });
    }
    if (!(await signedIn(request, env))) return redirect();
    if (url.pathname === '/admin/logout') {
      audit(request, env, ctx, 'Signed out');
      return redirect(await endSession(env));
    }
    if (url.pathname === '/admin/theme') {
      const palette = paletteById(data.get('palette'));
      if (!palette) return new Response('No such theme.', { status: 400 });
      await stats(env).setPalette(palette.id);
      forgetTheme();
      audit(request, env, ctx, 'Site colour changed', palette.name);
      return redirect(undefined, '/admin/colour');
    }
    return new Response('Not found.', { status: 404 });
  }

  if (!(await signedIn(request, env))) return url.pathname === '/admin' ? signInPage(env) : redirect();

  if (url.pathname === '/admin/export') {
    if (!(await validLink(env, url))) return new Response('This link has expired. Open Activity and download again.', { status: 403, headers: { 'Cache-Control': 'no-store' } });
    audit(request, env, ctx, 'Statistics downloaded', `${days} days`);
    return csv(await stats(env).report(days), days);
  }

  const page = url.pathname === '/admin' ? 'overview' : PAGES.find(([, id]) => id !== 'overview' && url.pathname === `/admin/${id}`)?.[1];
  if (!page) return new Response('Not found.', { status: 404 });

  const data = { page, days, theme: await currentTheme(env), email: account(env).email };
  if (['overview', 'audience', 'activity'].includes(page)) data.report = await stats(env).report(days);
  if (page === 'activity') data.exportLink = await signedLink(env, days);
  if (page === 'setup') data.checks = await checks(env);
  if (page === 'audit') {
    data.pageNumber = Math.max(1, Math.min(1000, Math.floor(Number(url.searchParams.get('page'))) || 1));
    data.encrypted = Boolean(env.DATA_KEY);
    Object.assign(data, await auditEntries(env, data.pageNumber));
  }
  return new Response(panel(data), { headers: HEADERS });
}
