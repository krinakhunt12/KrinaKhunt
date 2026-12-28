// Cloudflare Access in front of /admin. Access signs each request it lets through; this checks that signature,
// so the panel cannot be reached by going around Access. Off until ACCESS_TEAM_DOMAIN and ACCESS_AUD are set.
const TEAM = /^[a-z0-9-]+\.cloudflareaccess\.com$/;

let cache = { team: '', keys: [], until: 0 };

const decode = part => Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const read = part => JSON.parse(new TextDecoder().decode(decode(part)));

async function publicKeys(team) {
  if (cache.team === team && Date.now() < cache.until) return cache.keys;
  const { keys } = await fetch(`https://${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(5000) }).then(r => r.json());
  cache = { team, keys, until: Date.now() + 3_600_000 };
  return keys;
}

export async function accessAllowed(request, env) {
  const { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: audience } = env;
  if (!team && !audience) return true;
  // Half configured is refused, so a typo cannot silently switch the protection off.
  if (!audience || !TEAM.test(team ?? '')) return false;
  try {
    const [head, body, signature] = (request.headers.get('Cf-Access-Jwt-Assertion') ?? '').split('.');
    const { alg, kid } = read(head);
    const claims = read(body);
    const now = Date.now() / 1000;
    if (alg !== 'RS256' || claims.iss !== `https://${team}` || ![claims.aud].flat().includes(audience)) return false;
    if (!(claims.exp > now) || claims.nbf > now + 60) return false;
    const jwk = (await publicKeys(team)).find(k => k.kid === kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(signature), new TextEncoder().encode(`${head}.${body}`));
  } catch {
    return false;
  }
}
