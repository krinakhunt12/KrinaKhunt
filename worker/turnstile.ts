// The server-side Turnstile check, shared by the contact form and the admin sign-in.
export type Verdict = { success?: boolean; hostname?: string; action?: string; 'error-codes'?: string[]; metadata?: { result_with_testing_key?: boolean } };

type Check = { secret: string; token: string; ip: string; url: URL; hosts: (string | undefined)[]; action: string };

/** Returns '' when the token is good, why not when it is bad, and null when Cloudflare could not be asked. */
export async function verifyTurnstile({ secret, token, ip, url, hosts, action }: Check): Promise<string | null> {
  if (!token || token.length > 2048) return 'no token';
  const verdict: Verdict | null = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: token, remoteip: ip }),
    signal: AbortSignal.timeout(10_000),
  }).then(r => (r.ok ? (r.json() as Promise<Verdict>) : null)).catch(() => null);
  if (!verdict) return null;
  if (!verdict.success) return (verdict['error-codes'] ?? ['refused']).join(', ');
  // Cloudflare's test keys answer for "example.com" with no action. Allowed only when running on this computer.
  if (verdict.metadata?.result_with_testing_key === true && ['localhost', '127.0.0.1'].includes(url.hostname)) return '';
  if (!hosts.includes(verdict.hostname)) return 'wrong hostname';
  return verdict.action === action ? '' : 'wrong action';
}
