// A small firewall in front of everything the Worker answers. Cloudflare's own DDoS protection and WAF come before it.
const METHODS = new Set(['GET', 'HEAD', 'POST', 'OPTIONS']);
// Addresses only scanners ask for: this site has no PHP, no WordPress and no readable dot files.
const PROBES = /(^|\/)\.(?!well-known(\/|$))|\.(php|asp|aspx|jsp|cgi|sql|bak)$|(^|\/)(wp-admin|wp-login|wp-content|wp-includes|phpmyadmin|cgi-bin)(\/|$)/i;

/** Why a request is turned away, as a status code; 0 lets it through. */
export function blocked(request) {
  const url = new URL(request.url);
  if (!METHODS.has(request.method)) return 405;
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return 400; }
  if (PROBES.test(path)) return 404;
  // The image resizer may only fetch this site's own files, never another address (SSRF).
  if (url.pathname === '/_next/image') {
    const source = url.searchParams.get('url') ?? '';
    if (!source.startsWith('/') || source.startsWith('//') || source.includes('\\')) return 400;
  }
  return 0;
}
