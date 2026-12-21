# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build

The page itself has no build scripts. Use the CLI directly:

```bash
# Compile Tailwind CSS (run after editing styles.css or changing Tailwind config)
npx @tailwindcss/cli -i ./src/styles.css -o ./src/output.css

# Watch mode during development
npx @tailwindcss/cli -i ./src/styles.css -o ./src/output.css --watch

# Format with Prettier (sorts Tailwind classes automatically; config in prettier.config.cjs)
npx prettier --write src/index.html

# Build the delivered site: src/ minified into dist/ (terser, Tailwind --minify, html-minifier-next),
# then the size budget check (fails above 200 kB for page + wish code; the 512KB Club line is 250 kB)
npm run build
npm run size               # the budget check alone, on dist/

# "Make a wish" restyle feature: proxy deps, unit tests, local page + proxy with the mock model, browser tests
npm ci --prefix server
npm test
npm run dev:proxy          # http://localhost:3000, no API key needed
node test/e2e/run.mjs      # Playwright, builds and tests dist/ (SITE_DIR=src for sources); SHOTS=<dir> for screenshots (never into the repo)
```

The compiled `src/output.css` is committed to the repository (unminified, for development). The image serves `dist/` (not committed), built by the root `Dockerfile`. Page weight: everything the home page loads plus all of `src/magic/` must stay under the budget in `scripts/size.mjs`; don't add fonts, dependencies or big assets to the page.

## Architecture

This is a single-page static portfolio site with no framework or bundler.

- **`src/index.html`** — the entire page; header + hero section + experience timeline + footer
- **`src/impressum.html`**, **`src/datenschutz.html`** — legal pages (German), styled with `.legal`. The postal address is NOT in the repo (public): a `<!-- LEGAL_ADDRESS ... -->` marker that `scripts/build.mjs` replaces from `LEGAL_ADDRESS` (env) or `LEGAL_ADDRESS_FILE` (the Docker build mounts the `LEGAL_ADDRESS` Actions secret there; the published image sets `REQUIRE_LEGAL_ADDRESS=1`). Never commit personal data
- **`docs/`** — `make-a-wish.md` (the feature's operator guide) and `screenshots/` (small WebP shots used by the README only; other review screenshots never go into the repo)
- **`src/robots.txt`**, **`src/sitemap.xml`**: crawler rules (RFC 9309; `/api/` disallowed) and the sitemap it references. Add new pages to the sitemap. Cloudflare's managed robots.txt prepends its content-signal comments to this file. The root `httpd.conf` (copied into the image, not served) adds MIME types busybox lacks (`.xml`, `.webmanifest`, `.woff2`)
- **`src/styles.css`** — Tailwind v4 source: self-hosted fonts, Faustinus `@theme` tokens, a few hand-written rules
- **`src/output.css`** — compiled output, committed and served directly
- **`src/script.js`** — footer year, hero terminal, live rack. The rack (hover/click) and `kubectl get nodes` fetch `/api/rack` on the same origin (served by `apps/rack-status` in the faustinus/cloud repo): real Ready/CPU/memory of the three servers. On timeout (1.5 s), error, invalid shape or data older than 2 min the rack shows its static default again
- **`src/magic/`** — "Make a wish" restyle feature (chip above the hero terminal, or `magic`/`wish` in it; visitor-facing copy stays magical and never names an AI vendor), loaded lazily on first use:
  - `guard.js`: hard security checks for a generated version `{v, css, html, js}`, shared by browser and proxy (no network, storage, other windows, eval, forms, passwords; sizes)
  - `sandbox.js`: renders a version in a `sandbox="allow-scripts"` srcdoc iframe with a no-network CSP; a bootstrap routes links and reports alive/errors/missing CV texts to the parent. The parent page's CSP meta (`frame-src 'self'`) keeps the frame from navigating away
  - `magic.js`: version stack in sessionStorage (`magic.v2`; undo/redo/reset), the sticky Ember bar (shadow DOM, outside the frame), the wish window (a modal `<dialog>` (shadow DOM as well), the only place wishes are typed; the page, terminal and frame are inert while it is open), NDJSON client for `/api/magic`, watchdog (`magic.boot`), `?original` escape hatch
  - Security is enforced by code (sandbox, CSP, guard); "the CV information stays" (not the structure: full rebuilds are fine) by the author/reviewer prompts in `server/lib/llm.mjs`, which carry the CV verbatim as `CV_TEXT`. If CV content in `index.html` changes, update `CV_TEXT` (an e2e test checks they match)
  - Each wish carries the visitor's device (`{w, h, touch, mobile, dark}`); generated pages must work on phones and in light and dark mode
- **`server/`** — the `/api/magic` proxy (Node, `@anthropic-ai/sdk`): rate limits, spend cap, kill switch, author → checks → reviewer pipeline with one retry (a cut-off retries simpler, without thinking), mock model, Prometheus `/metrics` on its own port (`METRICS_PORT`, labels from fixed sets only). See `server/README.md` for env and deployment; image via `server/Dockerfile`
- **`blog/`**: blog.faustinus.eu, a separate Hugo site (own image via `blog/Dockerfile`, workflow `blog.yml`), outside the landing page's size budget. No client JS, nothing from third parties (`blog/scripts/check.sh`), fonts and icons mounted from `src/`, math rendered at build time with Hugo's embedded KaTeX (styles vendored in `blog/static/katex`, must match). Entries are Markdown in `blog/content/posts/`; see `blog/README.md`
- **`src/favicon.{ico,svg}`, `src/apple-touch-icon.png`, `src/img/brand/`** — Faustinus brand assets, copied from the brand kit (served locally, not from brand.faustinus.eu, so the page loads nothing from third parties as the Datenschutzerklärung promises)

## Deployment

Pushing to `master` triggers `.github/workflows/docker-publish.yml`, which:
1. Runs `npm install` and builds `output.css`
2. Builds a Docker image: a node stage runs `scripts/build.mjs` (minify + size budget), then `lipanski/docker-static-website` serves `dist/` as static files
3. Tests HTTP 200 on port 3000
4. Pushes to `ghcr.io` and signs with cosign

## Tailwind Setup

- **Version**: Tailwind v4, configured entirely in `src/styles.css` (`@theme`, `@plugin`); there is no `tailwind.config.js`
- **Brand (Faustinus)**: colors `ink` #0B0D12, `slate` #1B1F2A, `steel` #6B7280, `bone` #EDE8DF, single accent `ember` #FF5A1F, status-only `ok` #3DDC97 / `warning` #FFB020 (rack LEDs only). Rules: one accent, no gradients, no shadows, pills instead of sharp corners, circles only for status, `rounded-slab` (30%) for slab shapes, never recolor the mark's dot
- **Fonts**: Inter (`font-sans`, body), JetBrains Mono (`font-mono`, numbers/labels) and Faustinus Rack (`font-display`, the brand's own display face for the big headings: h1/h2 on the home page, h1 on the legal pages), self-hosted woff2 in `src/fonts/`. Inter and JetBrains Mono are trimmed with `scripts/subset-fonts.sh`; Faustinus Rack is generated by `scripts/font/rack.py` (`pip install fonttools brotli skia-pathops`, then `python3 scripts/font/rack.py`): every stroke is a mark slab (30% radius), straight joints in capitals keep the mark's gap, the full stop is the mark's circle, other dots are small slabs. If fonts change, update the font names in `datenschutz.html` section 2
- **Dark mode**: `media` strategy (Ink background in dark, Bone in light)
- **Plugins**: none (the legal pages use the hand-written `.legal` style in `styles.css`)
- **Sources**: `src/magic/`, `server/`, `test/`, `scripts/`, `blog/` and `README.md` are excluded from class scanning (`@source not`), so words in JS/prompts don't add CSS
- **Prettier**: `prettier-plugin-tailwindcss` auto-sorts classes using `src/styles.css`
