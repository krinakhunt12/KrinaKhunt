# Security

## What the code does

| Area | Behaviour | Where |
|---|---|---|
| Admin sign-in | Turnstile (action `admin_login`), then email and password. Five wrong passwords lock the address for 15 minutes. Every failure shows the same message; the audit log has the reason. | `worker/dashboard.js` |
| Session | 8 hours, `HttpOnly; Secure; SameSite=Strict`. Signing out ends every session. | `worker/auth.js` |
| Downloads | CSV links are signed, expire after 5 minutes and need a session. | `worker/auth.js` |
| Audit log | `/admin/audit`: sign-ins, failures, sign-outs, colour changes, downloads, refused requests. 90 days, at most 2000 failures and 2000 other events. | `worker/stats.js` |
| Encryption | Audit addresses and browser names are sealed with AES-GCM using `DATA_KEY`. Without it they are not recorded. Contact messages are not stored at all. | `worker/secure.js` |
| Firewall | Refuses unused methods and scanner paths; 300 requests a minute per address (static files are not counted). | `worker/firewall.js` |
| SSRF | The image resizer accepts only this site's own files. Other outgoing requests go to fixed or pattern-checked addresses, and `global_fetch_strictly_public` blocks internal ones. | `worker/firewall.js` |
| Access | Verifies Cloudflare Access's signed token on every `/admin` request, once configured. | `worker/access.js` |

## Secrets to add

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
npx wrangler secret put DATA_KEY      # paste the line above
```

Keep `DATA_KEY`: changing it makes older audit details unreadable.

## Switch on in the Cloudflare dashboard

### Cloudflare Access (a second lock on `/admin`)

1. Zero Trust → Access → Applications → Add → Self-hosted.
2. Domain `krinakhunt.in`, path `admin`. Policy: Allow → Emails → your address.
3. Copy the **Application Audience (AUD) tag**, and note your team domain (`<name>.cloudflareaccess.com`).
4. Add to the Worker: `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN`, both, as secrets.

With both set, a request without a valid Access token gets 403. With only one set, everything under `/admin` is
refused. If you lock yourself out, delete both secrets and press Deploy.

### DDoS and firewall (dashboard → krinakhunt.in → Security)

- DDoS protection is automatic for proxied domains. Nothing to switch on.
- **Bots → Bot Fight Mode**: optional. Check that search engines and link previews still work afterwards.
- **WAF → Managed rules**: enable the free managed ruleset.
- **WAF → Rate limiting rules**: one rule, URI path starts with `/admin/login` or `/api/contact`, then block.
  This stops floods before they reach the Worker.
- During an attack: **Under Attack Mode** on the domain's overview page.

## mTLS

Not used between services, because there is nothing to put it between: the Worker reaches its Durable Object
through an internal binding, not a network connection. Calls to Turnstile and Datadog use TLS, and neither accepts
client certificates. To require a certificate from your own browser for `/admin`, use Cloudflare Access with mTLS.

## If sign-in stops working

The security check refuses sign-in when it fails or cannot be reached. If the contact form works but sign-in does
not, check the reason in the Worker's logs (`Admin login failed: …`). To go back to the previous version:
`npx wrangler rollback`.
