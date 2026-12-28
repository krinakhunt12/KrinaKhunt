# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

```bash
npm run dev       # next dev on :3000: pages only, no Worker
npm run lint      # eslint .
npm test          # node:test for the contact endpoint (tests/), Turnstile and email mocked
npx tsc --noEmit  # type check (covers .ts/.tsx only, not the Worker's .js files)
npm run build     # OpenNext build of the Cloudflare Worker (runs `npx next build` inside)
npm run preview   # build, then run in Cloudflare's local runtime
npm run deploy    # publish the last build
npm run icons     # regenerate per-palette icons into public/
```

`build:cf` is an alias of `build`.

## Architecture

krinakhunt.in is a Next.js App Router portfolio deployed to Cloudflare Workers through OpenNext.

### Two layers

- **`src/`**: the Next.js app. Every page is prerendered and served from the static-assets incremental cache (`open-next.config.ts`), so there is no ISR or server storage for pages. There are no API routes under `src/app/` for runtime work.
- **`worker.js` + `worker/`**: wraps the OpenNext handler; plain JavaScript, except the contact form (`contact.ts`, `email.ts`). It owns everything dynamic: the `www`/http redirect, `/api/track`, `/api/contact`, the `/admin` panel, palette theming and `/_next/image` edge caching. State lives in one SQLite Durable Object, `SiteStats` (`worker/stats.js`).

`next dev` runs only the first layer. `track()` and Turnstile are switched off in development; anything touching the Worker needs `npm run preview`.

### Colour: two independent settings

- **Palette** (site-wide, chosen by the owner in `/admin`): stored in the Durable Object. `worker/theme.js` sets `data-palette` on `<html>` with `HTMLRewriter` and serves icons from `public/icons/<id>/`.
- **Light/dark** (per visitor): `data-theme`, from `localStorage`.

A palette is defined twice: `src/data/palettes.json` (Worker, admin panel, icons) and `src/app/themes.css` (site CSS). Change both, then run `npm run icons`. The first JSON entry (`mint`) is the default, and its icons are also the top-level files in `public/`.

A new themed icon path must be listed in both `THEMED` (`worker/theme.js`) and `assets.run_worker_first` (`wrangler.jsonc`).

### Content drives the pages

Projects, experience and FAQs are in `src/constants.ts`, articles in `src/data/posts.ts`, the skills "periodic table" in `src/data/elements.ts`. Project pages, the sitemap, `llms.txt`, RSS and the article charts are derived from these.

- A project's URL slug comes from its title (`src/lib/projects.ts`), so renaming one changes its URL.
- `tech` strings link to skills through each element's `aliases`.
- `<!--chart:name-->` in post HTML is replaced by the matching chart in `PostChart`.
- Removed article ids are permanently redirected by the `retired` list in `next.config.ts`.
- Page metadata goes through `pageMeta()` in `src/lib/site.ts`.

### Headers and CSP

Response headers come from three places:

- pages: `next.config.ts` (any new third-party origin must be added to the CSP there)
- files in `public/`: `public/_headers`
- `/admin`: `worker/dashboard.js`, whose CSP forbids all scripts (the sign-in page allows only Turnstile), so the panel (`worker/views.js`) is server-rendered HTML with forms and inline SVG, one page per section

### Environment values

- `NEXT_PUBLIC_*` values are baked in at build time (Cloudflare **build** variables; `.env.local` locally).
- Worker secrets (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `TURNSTILE_SECRET_KEY`, `DESTINATION_EMAIL`, `DATADOG_API_KEY`) are read only in `worker/`; locally they go in `.dev.vars`, not `.env` (OpenNext copies `.env` into the bundle). Never reference a secret under `src/`.
- The Turnstile site key falls back to `src/data/turnstile.json`; it is public by design.
- `src/lib/contact.ts` holds the form rules used by both the page and the Worker. Without the Turnstile secret, `DESTINATION_EMAIL` or the email binding, `/api/contact` returns 503 and sends nothing.

`EMAIL-SETUP.md` (contact form, Email Routing, Turnstile), `SECURITY.md` (firewall, audit log, Cloudflare Access), `MONITORING-SETUP.md` (Datadog, SonarQube) and `SEO-SETUP.md` (search consoles, AI bot rules) cover external setup.
