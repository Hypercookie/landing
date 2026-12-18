<div align="center">

<a href="https://faustinus.eu"><img src="src/favicon.svg" width="72" height="72" alt="Faustinus mark"></a>

# faustinus.eu

**Jannes Müller's personal page: one static HTML file, a live homelab rack, a CV timeline, and a button that lets every visitor rebuild the page with a wish.**

[![Build and publish](https://github.com/Hypercookie/landing/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/Hypercookie/landing/actions/workflows/docker-publish.yml)
[![Blog](https://github.com/Hypercookie/landing/actions/workflows/blog.yml/badge.svg)](https://github.com/Hypercookie/landing/actions/workflows/blog.yml)
[![512KB Club: Orange Team](src/img/badges/512kb-club-orange-team.svg)](https://512kb.club)
[![Quillx: 3/5 · Adapted](https://raw.githubusercontent.com/qainsights/quillx/main/badges/quillx-3.svg)](https://github.com/qainsights/quillx)

[faustinus.eu](https://faustinus.eu) · [blog.faustinus.eu](https://blog.faustinus.eu) · [Changelog](CHANGELOG.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/landing-desktop-dark.webp">
  <img src="docs/screenshots/landing-desktop-light.webp" alt="The landing page on a desktop: the Faustinus mark, 'Hey, I'm Jannes.' in the brand's display face, a short intro, contact and GitHub buttons and the 'Make a wish' chip" width="100%">
</picture>

## What this is

A personal CV page that tries to be small, fast and private, and still have some fun:

- **One static page.** Plain HTML, Tailwind v4 and a little vanilla JavaScript. No framework, no bundler, no cookies, no analytics and nothing loaded from third parties.
- **A hero terminal.** Type `help`. `kubectl get nodes` and the rack next to the heading show the real state of the three servers the site runs on (`/api/rack`), and fall back to a static picture when that API is slow or away.
- **An experience timeline** with work and study filters.
- **Make a wish.** A visitor describes a new look ("a 90s newspaper", "make it snow", "a snake game that reveals my CV") and gets their own version of the page, rendered in a locked-down sandbox and visible only to them. See [Make a wish](#make-a-wish).
- **A blog** at [blog.faustinus.eu](https://blog.faustinus.eu) for project write-ups, a separate Hugo site in [`blog/`](blog/).
- **Under 250 kB, all in.** Listed in the [512KB Club](https://512kb.club)'s Orange Team, and the build fails if the page grows past its budget.

## Screenshots

| | Light | Dark |
|---|---|---|
| **Phone** | <img src="docs/screenshots/landing-phone-light.webp" alt="Landing page on a phone, light mode" width="260"> | <img src="docs/screenshots/landing-phone-dark.webp" alt="Landing page on a phone, dark mode" width="260"> |
| **Blog, desktop** | <img src="docs/screenshots/blog-desktop-light.webp" alt="Blog index on a desktop, light mode" width="400"> | <img src="docs/screenshots/blog-desktop-dark.webp" alt="Blog index on a desktop, dark mode" width="400"> |
| **Blog, phone** | <img src="docs/screenshots/blog-phone-light.webp" alt="Blog index on a phone, light mode" width="260"> | <img src="docs/screenshots/blog-phone-dark.webp" alt="Blog index on a phone, dark mode" width="260"> |

| The wish window | One visitor's version ("make this cocktail themed") |
|---|---|
| <img src="docs/screenshots/wish-window-desktop-light.webp" alt="The 'Make a wish' window over a restyled page" width="420"> | <img src="docs/screenshots/wish-desktop-light.webp" alt="The page rebuilt as a cocktail bar menu, with the Ember bar at the top: undo, redo, hold to compare, make a wish, break the spell" width="420"> |

Screenshots are taken from a local build with the mock model (`npm run dev:proxy`); the live rack shows its static default there.

## The Faustinus brand

The page and the blog wear the Faustinus brand: a mark made of three rounded slabs and an Ember dot.

| Token | | Use |
|---|---|---|
| `ink` | `#0B0D12` | dark background, text on light |
| `slate` | `#1B1F2A` | dark surfaces |
| `steel` | `#6B7280` | secondary text |
| `bone` | `#EDE8DF` | light background, text on dark |
| `ember` | `#FF5A1F` | the one accent |
| `ok` / `warning` | `#3DDC97` / `#FFB020` | status LEDs of the rack only |

Rules: one accent, no gradients, no shadows, pills instead of sharp corners, circles only for status, and the mark's dot is never recoloured. Light and dark mode follow the system.

Type: **Inter** for text, **JetBrains Mono** for numbers and labels, and **Faustinus Rack** for the big headings: the brand's own display face, generated from the mark's geometry by [`scripts/font/rack.py`](scripts/font/rack.py) (every stroke is a slab, the full stop is the mark's circle; 4.6 kB). All fonts are self-hosted and subset (SIL OFL 1.1). Brand assets are copied into `src/` rather than hotlinked, because the privacy policy promises no third-party requests.

## Stack

| Part | What |
|---|---|
| Page | [`src/index.html`](src/index.html), Tailwind CSS v4 ([`src/styles.css`](src/styles.css), no config file), vanilla JS ([`src/script.js`](src/script.js)) |
| Legal pages | [`src/impressum.html`](src/impressum.html), [`src/datenschutz.html`](src/datenschutz.html) (German) |
| Build | [`scripts/build.mjs`](scripts/build.mjs): `src/` minified into `dist/` (terser, Tailwind `--minify`, html-minifier-next), then the size check [`scripts/size.mjs`](scripts/size.mjs) |
| Make a wish | Browser: [`src/magic/`](src/magic/) (sandbox, guard, UI). Server: [`server/`](server/), a small Node proxy for `/api/magic` with rate limits, a spend cap and a mock model |
| Blog | [`blog/`](blog/): Hugo, no client JS, math rendered at build time with KaTeX |
| Serving | `lipanski/docker-static-website` (busybox httpd) in a container on k3s, behind Cloudflare |
| CI | GitHub Actions: images on `ghcr.io`, signed with cosign; Dependabot; release-please |

## Run it locally

You need Node 22. The page has no dev server of its own; any static server works, and the proxy's dev server serves the page and the wish API on one origin.

```bash
npm ci                            # Tailwind, Prettier, the build's minifiers
npm ci --prefix server            # the wish proxy's dependencies

npm run dev:proxy                 # http://localhost:3000: page + wish API with the mock model, no API key
SITE_DIR=dist npm run dev:proxy   # the same, serving the built dist/ instead of src/
```

After changing classes or styles, rebuild the CSS (the unminified `src/output.css` is committed):

```bash
npx @tailwindcss/cli -i ./src/styles.css -o ./src/output.css            # once
npx @tailwindcss/cli -i ./src/styles.css -o ./src/output.css --watch    # while working
npx prettier --write src/index.html                                     # format and sort classes
```

The blog runs on its own: see [`blog/README.md`](blog/README.md) (`hugo server` in `blog/`, or its Dockerfile).

## Build and test

```bash
npm run build          # src/ -> dist/ (minified), then the size budget check
npm run size           # the budget check alone, on dist/
npm test               # unit tests (node:test): guard, pipeline, limits, proxy, prompts, sandbox
node test/e2e/run.mjs  # browser tests (Playwright, Chromium) against dist/, mock model
```

Set `SHOTS=/some/dir` to keep the e2e screenshots. Point it outside the repository: review screenshots are never committed (the README's own screenshots in `docs/screenshots/` are the exception).

## Page weight

The 512KB Club counts everything a page delivers, uncompressed. Here that means the HTML, the stylesheet, the fonts Latin text loads, the images, the page script and **all** of the wish code in `src/magic/` (loaded on first use, but counted anyway).

- The club's Orange Team line is 250 kB. The build fails above **200 kB** (`SIZE_BUDGET` overrides), so there are 50 kB of headroom.
- Today the total is about **149 kB** (`npm run build` prints the breakdown, file by file).
- Cloudflare can inject its own scripts on the live site (bot challenge, analytics beacon, email decoding). Those are not part of the build and should stay switched off.

It used to be 259 kB. What brought it down: the minifying build step, a 1 kB hand-written `.legal` style instead of the typography plugin, fonts without the OpenType features and hinting the page never uses (88.7 → 53.6 kB, [`scripts/subset-fonts.sh`](scripts/subset-fonts.sh)), and a wish frame that inlines only the font files the page already has. Don't add fonts, dependencies or large assets to the page.

## Make a wish

A chip above the hero terminal (or `magic` in it) opens the wish window. The wish goes to `/api/magic`, a small proxy that holds the API key, enforces rate limits, a daily spend cap and a kill switch, and runs an author model, hard checks and a reviewer model. The result is a version `{css, html, js}` that the browser checks again and renders in a `sandbox="allow-scripts"` iframe with a no-network CSP. It lives only in that visitor's tab; undo, redo, compare and reset are always on screen, and `?original` always shows the untouched page.

Two rules hold for every version:

- **Security is enforced by code**: sandbox, CSP and the shared guard ([`src/magic/guard.js`](src/magic/guard.js)), never by a prompt.
- **The CV information stays**: any layout or theme is fine, even a game, as long as every fact is still in the page. The prompts carry the CV verbatim, a reviewer checks it, and the browser checks it once more.

Visitor-facing text never names a model vendor; the feature is presented as magic.

The full operator guide (what visitors see, the security model, costs, configuration, deployment, tests and the kill switch) is in **[docs/make-a-wish.md](docs/make-a-wish.md)**, and the proxy's environment and deployment details are in [`server/README.md`](server/README.md).

## The blog

[blog.faustinus.eu](https://blog.faustinus.eu) lives in [`blog/`](blog/) as its own Hugo site with its own image, so it doesn't count toward the landing page's size.

- No JavaScript in the browser: math (KaTeX) and code highlighting are rendered when the site is built.
- Nothing from third parties: fonts and icons are mounted from `src/`, KaTeX's styles are vendored, and [`blog/scripts/check.sh`](blog/scripts/check.sh) fails the build otherwise.
- An entry is a Markdown file in `blog/content/posts/<slug>/index.md`. How to write one is in [`blog/README.md`](blog/README.md).

## The legal pages and the postal address

German law requires a postal address in the Impressum and the Datenschutzerklärung, so the served pages show one. **The repository doesn't.** The sources carry a marker comment, and `scripts/build.mjs` puts the address in its place at build time:

- in CI, from the Actions secret **`LEGAL_ADDRESS`** (street and town, one per line), mounted into the Docker build as a BuildKit secret, so it is not in the image's build history;
- locally, from the environment: `LEGAL_ADDRESS=$'Street 1\n12345 Town' npm run build`. Without it, a local build shows a visible placeholder;
- the published image is built with `REQUIRE_LEGAL_ADDRESS=1` and fails without the secret, so a page without an address can't ship.

This repository is public: never commit personal data (addresses, phone numbers, private emails, screenshots with any of these).

## Release process

1. Work happens on branches and lands on `master` through pull requests with [Conventional Commit](https://www.conventionalcommits.org/) titles (`feat:`, `fix:`, `docs:` …). Dependabot keeps actions, npm packages and the Hugo image current.
2. Every push to `master` runs [`docker-publish.yml`](.github/workflows/docker-publish.yml): it builds the image (minify, size budget, address injection), checks that it answers HTTP 200, pushes `ghcr.io/hypercookie/landing` and signs it with cosign. [`blog.yml`](.github/workflows/blog.yml) does the same for `ghcr.io/hypercookie/landing-blog` when the blog changes, and [`magic-proxy.yml`](.github/workflows/magic-proxy.yml) tests and smoke-tests the wish proxy image.
3. [release-please](.github/workflows/release-please.yml) keeps a release PR open that bumps the version and writes the [CHANGELOG](CHANGELOG.md). Merging it tags `vX.Y.Z`, and both images get that same version tag.
4. The cluster's GitOps repository picks up the new image version (Renovate opens the bump), and k3s rolls it out.

## Repository layout

```
src/            the page: index.html, legal pages, styles, script, fonts, images, magic/ (wish client)
server/         the /api/magic proxy (Node), its Dockerfile and README
blog/           blog.faustinus.eu (Hugo), its Dockerfile and README
scripts/        build, size budget, font subsetting, Faustinus Rack generator
test/           unit tests, e2e tests, UX mock generator
docs/           make-a-wish.md (operator guide), screenshots for this README
Dockerfile      the landing page image (node build stage, then a static server)
```

`CLAUDE.md` has the same map in more detail, written for coding agents.
