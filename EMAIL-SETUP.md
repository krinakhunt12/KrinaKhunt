# Contact form, Email Routing and Turnstile setup

`/contact` posts to `/api/contact` on the same Worker. The Worker checks the input, verifies the Turnstile token,
and emails the message to you through Cloudflare Email Routing, with the visitor as Reply-To. No third-party email
service is used. The code is in `worker/contact.ts`, `worker/email.ts` and `src/lib/contact.ts`.

The site is a **Cloudflare Worker** (built with OpenNext), not Cloudflare Pages, so there are no Pages variables,
no API subdomain and no CORS rules.

## Do this before deploying

Until steps 1 to 3 are done, the form answers "not available right now" and sends nothing.

### 1. Email Routing (dashboard → `krinakhunt.in` → Email → Email Routing)

1. **Destination addresses**: add your personal Gmail and press the link Cloudflare sends to it. It must show **Verified**.
2. **Routing rules → Custom addresses**: create these three, each with the action "Send to an email" → that Gmail.
   Look at the existing rules and the catch-all first, so you do not replace one by accident.
   - `contact@krinakhunt.in`
   - `info@krinakhunt.in`
   - `support@krinakhunt.in`
3. Send a message from another mailbox to each of the three and check that it arrives.

This covers receiving. Gmail does not gain the ability to *send* as these addresses.

### 2. Worker secrets (Workers & Pages → `krinakhunt` → Settings → Variables and Secrets)

Add as type **Secret**, or with the commands:

```bash
npx wrangler login
npx wrangler secret list                      # names only: see what is already there
npx wrangler secret put DESTINATION_EMAIL     # the verified Gmail address from step 1
npx wrangler secret put TURNSTILE_SECRET_KEY  # only if it is not already listed
```

- The secret must be a **runtime** secret. One added only under Settings → Build is invisible to the Worker.
- An existing secret named `NEXT_PUBLIC_TURNSTILE_SECRET_KEY` still works. Renaming it to `TURNSTILE_SECRET_KEY`
  is tidier: add the new one with the same value, deploy, then delete the old one.
- `FROM_EMAIL` and `ALLOWED_ORIGIN` come from `vars` in `wrangler.jsonc`. If the dashboard already has a secret
  with either name, delete it, or the deploy fails.

### 3. Turnstile (dashboard → Turnstile → your widget)

- **Hostname management** includes `krinakhunt.in`.
- **Widget mode** is **Managed**. The mode is set here, not in code.
- The site key stays where it is: the `NEXT_PUBLIC_TURNSTILE_SITE_KEY` build variable, or `src/data/turnstile.json`.

The widget's action is `contact_form`, and the Worker accepts only that action from a hostname in `ALLOWED_ORIGIN`.

## Deploy

```bash
npm test && npm run typecheck && npm run lint
npm run build
npm run deploy
```

If Cloudflare builds from Git, merging to the production branch deploys, so finish the steps above first.
`wrangler.jsonc` already declares the email binding (`CONTACT_EMAIL`) and the rate limit (`CONTACT_LIMITER`);
both are created by the deploy. The custom domain and routes are not touched.

Afterwards, send a real message from `https://krinakhunt.in/contact`. In Gmail, check that it is not in Spam, that
**Show original** says `DKIM: PASS` and `DMARC: PASS`, and that Reply addresses the visitor.

## DNS

Email Routing adds these itself. All were present when checked on 28 December 2026:

| Type | Name | Value |
|---|---|---|
| MX | `krinakhunt.in` | `route1.mx.cloudflare.net`, `route2.mx.cloudflare.net`, `route3.mx.cloudflare.net` |
| TXT (SPF) | `krinakhunt.in` | `v=spf1 include:_spf.mx.cloudflare.net ~all` |
| TXT (DKIM) | `cf2024-1._domainkey` | added by Cloudflare |
| TXT (DMARC) | `_dmarc` | `v=DMARC1; p=reject;` |

Keep one SPF record per name. DMARC is `p=reject`, so mail that fails authentication is refused, not sent to Spam.

If sending fails with `E_SENDER_DOMAIN_NOT_AVAILABLE` in the Worker logs, also onboard the domain under
**Email Sending** in the dashboard. Its records sit on the `cf-bounce` names. Keep the existing DMARC record.
Sending to your own verified address is free; sending to anyone else needs Workers Paid, which this form does not do.

## Settings

| Name | Kind | Where |
|---|---|---|
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | public | build variable, or `src/data/turnstile.json` |
| `NEXT_PUBLIC_CONTACT_API_URL` | public, optional | build variable; a path on this site, default `/api/contact` |
| `TURNSTILE_SECRET_KEY` | secret | Worker |
| `DESTINATION_EMAIL` | secret | Worker |
| `FROM_EMAIL` | plain | `wrangler.jsonc`; also change `allowed_sender_addresses` there |
| `ALLOWED_ORIGIN` | plain | `wrangler.jsonc`; several origins may be separated by commas |

Rate limit: 5 messages a minute from one address, in `ratelimits` in `wrangler.jsonc` (`period` is 10 or 60).
Cloudflare counts this per location and approximately, so treat it as a brake and not an exact quota.

No longer used, and safe to delete from the dashboard: `NEXT_PUBLIC_WEB3FORMS_KEY`, `NEXT_PUBLIC_CONTACT_API`,
`NEXT_PUBLIC_CONTACT_KEY`, `WEB3FORMS_KEY`.

## Local testing

`npm test` mocks Turnstile and email. For the whole flow:

1. Copy `.dev.vars.example` to `.dev.vars`, and use Cloudflare's test secret `1x0000000000000000000000000000000AA`
   and any `DESTINATION_EMAIL`.
2. Build with the test site key, then start the Worker:
   ```bash
   NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA npm run preview
   ```
   In PowerShell: `$env:NEXT_PUBLIC_TURNSTILE_SITE_KEY='1x00000000000000000000AA'; npm run preview`
3. No email leaves your computer. Wrangler prints the files it wrote the message to.

**Build again without the test key before `npm run deploy`**, which publishes the last build.
