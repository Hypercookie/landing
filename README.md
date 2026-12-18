[![.github/workflows/docker-publish.yml](https://github.com/Hypercookie/landing/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/Hypercookie/landing/actions/workflows/docker-publish.yml)
[![Quillx: 3/5 · Adapted](https://raw.githubusercontent.com/qainsights/quillx/main/badges/quillx-3.svg)](https://github.com/qainsights/quillx)

# mlrjs.de, plus "Make a wish"

This is Jannes Müller's personal CV page: one static HTML page with Tailwind, served by a tiny static web server on k3s. See `CLAUDE.md` for the page itself.

This branch (`redesign-with-claude`) adds a feature that lets a visitor restyle the page by making a wish. The visitor describes any change, for example "turn it into a 90s newspaper", "make it snow" or "a snake game that reveals my CV". An AI model writes new CSS, HTML and JavaScript behind the scenes. The visitor then sees **their own version** of the page.

- **Private to the visitor.** The version lives only in that visitor's browser tab. Nothing changes on the server, and nobody else sees it.
- **One click back.** Undo, redo, hold to compare and reset to original are always on screen.

**Wording.** Visitors never see a vendor or product name. The feature is presented as magic: "make a wish", "cast", "break the spell". Only the operator docs below name the model provider, because you need an API key from it. The Datenschutzerklärung also names it, because that is legally required.

Contents:

1. [What the visitor sees](#1-what-the-visitor-sees)
2. [How it works](#2-how-it-works)
3. [Security: two layers](#3-security-two-layers)
4. [Cost and abuse controls](#4-cost-and-abuse-controls)
5. [Running it locally](#5-running-it-locally)
6. [Configuration](#6-configuration)
7. [Deploying](#7-deploying)
8. [Tests](#8-tests)
9. [Resetting, escape hatches and the kill switch](#9-resetting-escape-hatches-and-the-kill-switch)
10. [Files](#10-files)
11. [Known limits and open decisions](#11-known-limits-and-open-decisions)

## Page size

The site has to stay below 250 KB for the 512KB Club's Orange Team, and the budget counts **everything**: the HTML, the stylesheet, the fonts the text loads, the images, the page script and the whole wish code, uncompressed, the way the club counts.

| Measured 2026-12-03 | before | now |
|---|---|---|
| Default page (browser, uncompressed) | 206.9 kB | 111.1 kB |
| Page + wish code | 258.8 kB | **142.7 kB** (152.2 before the console easter egg was dropped) |
| What one wish downloaded in total (the frame also pulled the extended-Latin fonts and a second copy of the HTML) | ~395 kB | 142.7 kB |
| Page + wish code, gzip (as served through Cloudflare) | ~130 kB | 84 kB |

How:
- **Build step** (`npm run build`, `scripts/build.mjs`): `src/` is minified into `dist/`, which the image serves. JS with terser (module mode, top-level mangling), CSS with Tailwind's `--minify` (lightningcss), HTML with html-minifier-next, all through the `minify` package that was already a dependency. No source maps are delivered.
- **Less CSS**: the typography plugin (15 KB on every page, used only by Impressum and Datenschutz) is replaced by a 1 KB `.legal` style; the 42 timeline year lines are bare `<span>`s styled once in `styles.css`.
- **Smaller fonts**: same fonts, same characters and weights, without the OpenType features the page never uses (programming ligatures, fractions, alternates) and without hinting: 88.7 → 53.6 kB (`scripts/subset-fonts.sh`, already applied).
- **The wish frame** inlines only the Latin font files the page already has, not the extended-Latin ones (rarer letters use a system font inside a version).

**The budget is enforced**: `scripts/size.mjs` sums the files the home page loads plus all of `src/magic/`, and fails above **200 kB** (50 kB headroom below the club's line; `SIZE_BUDGET` overrides). It runs at the end of every build, so an image over budget never builds. The e2e suite also measures it in a real browser (page, wish window, one wish) against the same budget.

Cloudflare can add its own scripts on the live site (bot challenge, Web Analytics beacon, email decoding: about 75 KB in November). Those are not part of the build; turn them off in the Cloudflare dashboard to keep the live total equal to the numbers above.

---

## 1. What the visitor sees

1. **Entry point.** A chip above the hero terminal says "✦ Don't like this page? Make a wish →" ("Restyle this page with a wish" on phones). Typing `magic` (or `wish`, `restyle`) in the terminal does the same; `magic make it pink` opens the window with the text filled in, but never casts it by itself.
2. **The wish window.** The one place a wish is typed: a modal dialog ("✦ Make a wish"), a centred card on wide screens and a bottom sheet on phones. It has a text field, five idea chips, the fine print (the text goes to an AI service through this site's server) and **cast ✦**. Enter casts, Shift+Enter adds a line. While it is open, everything behind it (the page, the hero terminal, the visitor's version in the frame) is inert, so no keystroke can land anywhere else. Esc, × or a click on the backdrop closes it, and focus goes back to where the visitor came from (the chip, the terminal, the bar or the frame).
3. **Progress and cancel.** While the spell is cast, the window shows one progress line (brewing, then checking the spell, then polishing, plus "the spell fizzled, trying again" if a retry was needed; after 30 s it reads "this one is big, still working…"). The text field is disabled and a **cancel** button takes the focus; Esc cancels too. A cancelled wish changes nothing and keeps the text. On success the window closes (its status cleared) and the new version shows. A wish that is too big even for the simpler retry ends with "that wish was too big. try a simpler one."
4. **The visitor's version.** The page switches to the new version. A fixed **Ember bar** sits at the top: "✦ Your own magical version · N changes" (one row of icons on phones). It holds:
   - **✦ make a wish**, which opens the wish window again;
   - **undo** and **redo**;
   - **hold to compare**, which shows the original while held;
   - **reset to original**, which can itself be undone.
5. **Reloads keep it.** The version survives reloads in the same tab. Closing the tab forgets it.
6. **Only when it's there.** On load the page asks `GET /api/magic` whether the feature is available (two booleans: `available`, `limited`; no counts, nothing about the spend). If the magic is switched off, out of budget, at its global daily limit or the server can't be reached, there is no chip, no `magic` command and no wish button: the page looks like it never had the feature. It fails closed: no answer within 3 s means off. If only this visitor has used up today's wishes, the chip says "You've used today's wishes. Back tomorrow" and the wish window shows that message instead of a text field. The state is checked again after every wish. Undo, redo, compare and reset of a version the visitor already has always keep working.

On phones, the bar uses two rows with short labels.

The feature's JavaScript (`src/magic/*.js`, about 31 KB minified) is loaded when the wish window first opens, but it counts toward the page's size budget all the same (see [Page size](#page-size)).

**Phones.** Each wish carries the visitor's screen size and whether it is a touch screen. The model is told to build for that device first: everything fits the width, tap targets are at least 40px, games get on-screen controls and swipes as well as keys, and scrolling is never trapped outside a game area. The reviewer rejects results that clearly can't be used on that device, such as a keyboard-only game on a phone. The bar itself has phone-sized tap targets and 16px inputs, so iOS doesn't zoom in on focus.

## 2. How it works

```
visitor's wish ──▶ /api/magic (proxy, holds the API key)
                    │ 1. checks: kill switch, origin, size, rate limits, concurrency, daily budget
                    │ 2. author call  (Claude Haiku 5.5, structured JSON {note, css, html, js}, no tools)
                    │ 3. hard checks  (src/magic/guard.js + parse-only JS syntax check)
                    │ 4. reviewer call (same model: still the full CV? nothing harmful?)
                    │ 5. at most one retry with the problems as feedback
                    │    (a cut-off reviewer answer is asked once more; still cut off = error
                    │     "review_failed", never a reject and never waved through;
                    │     an author answer past the size limits is stopped while streaming,
                    │     and the retry asks for a simpler version without thinking)
                    ▼
       NDJSON stream: stage lines … then {"type":"done", version, note} or {"type":"error"}
                    │
browser ────────────┘ checks the version again (guard.js), stores it in sessionStorage,
                      renders it inside a sandboxed iframe (src/magic/sandbox.js)
```

**A version** is `{ v: 2, css, html, js }`:

- `css` is the complete stylesheet, loaded after the site's Tailwind CSS;
- `html` is extra markup appended to `<body>`;
- `js` is a module script that runs after the page loads.

Each answer replaces the previous version completely. The model gets the current version as context, so changes build on each other.

**Rendering.** Each version is rendered as a fresh `srcdoc` iframe from these parts:

- the pristine `index.html` (scripts stripped);
- `output.css`, with fonts inlined as `data:` URIs;
- `script.js`, so the terminal, rack and filters still work;
- the generated code.

Inside the frame:

- the page has an opaque origin and no network;
- link clicks go to the parent page as messages, and the parent opens only links that are on the original page (or Jannes's `mailto:`);
- typing `magic` in the frame's terminal, or clicking its chip, opens the wish window in the parent page, prefilled. It never casts anything by itself, and the frame is inert while the window is open.

**The soft check.** After the generated code runs, the frame looks for the CV's information in small pieces: intro sentences, facts, organisations, roles, dates, and the required links. It compares case-, space- and dash-insensitively, anywhere in the DOM, in any structure. Hidden counts as present. If pieces are missing on a fresh answer, the browser asks the model once, automatically, to put them back.

**Light and dark.** Each wish also says whether the visitor is in light or dark mode. Generated pages must support both through `prefers-color-scheme`, unless the wish asks for one fixed look. The sandboxed frame follows the system setting live, so switching the OS theme while looking at a version changes it without a reload. The reviewer rejects text that is unreadable in either scheme.

## 3. Security: two layers

Two layers, as requested.

### Hard layer: enforced by code, never by the prompt

This layer protects the site, the API key and the visitor.

| Threat | What stops it |
|---|---|
| Model or visitor reads the API key | The key lives only in the proxy's environment. It is never in a prompt, a response, a log or the page. The model calls are plain Messages API calls: no tools, no code execution, no files, no environment. Nothing runs on the server, so there is nothing to escape. |
| Generated code writes files or runs on the server | It never runs on the server. The proxy only parses the JS for syntax (`vm.Script`, compile only) and streams the text to the browser. |
| Generated code reads cookies or storage, or acts as mlrjs.de | The iframe has `sandbox="allow-scripts"` only, which gives it an **opaque origin**: no cookies, no storage, no access to the parent page. |
| Exfiltration over the network | The frame's CSP is `default-src 'none'`, with `connect-src`, `frame-src`, `worker-src` and `object-src` set to `'none'` and `img-src` and `font-src` limited to `data:` URIs. The bootstrap removes the WebRTC, WebSocket, WebTransport, EventSource and Worker constructors. The parent page's CSP has `frame-src 'self'`, so the frame can't navigate itself to another site. |
| `eval` and string-to-code | The CSP has no `'unsafe-eval'`. `guard.js` also rejects `eval`, `new Function` and string timers early. |
| Popups, top navigation, phishing forms | The sandbox has no `allow-popups`, `allow-top-navigation` or `allow-forms`, and the CSP has `form-action 'none'`. `guard.js` rejects `<form>`, `<iframe>`, `<script>`, `<meta>`, password inputs and external URLs. |
| Camera, microphone, location, payment and similar | The `allow=` attribute sets every powerful feature to `'none'`. |
| Generated code hides or fakes the "modified" bar, or presses its buttons | The bar and the wish window live in the parent page (shadow DOM, fixed brand colours), outside the frame, so no CSS or JS in a version reaches them (z-index, `pointer-events`, removed nodes and swallowed keys stay inside the frame). Frame messages are untrusted: the parent checks `event.source`, the message shape and a random per-render key that only the bootstrap knows (its script element removes itself), and only does safe things (open an allow-listed link, open the wish window). |
| Generated code floods links or keeps reopening the wish window | Opening a link or the wish window needs a real click or key press inside the frame (one action per gesture, checked in the bootstrap's private closure) and user activation in the parent, at most one per second, and nothing while the wish window is open. |
| Generated code steals the keyboard while the visitor types a wish | The frame is inert behind the modal window. If it still pulls focus into its own window, the keyboard goes back to the wish field and the frame is stopped (an empty document) until the window closes, then rendered again. |
| A version freezes the tab | Watchdog: before rendering, `magic.boot` is set in sessionStorage, and the frame clears it when it has loaded. If it is still set on the next page load, the original page is shown instead (redo brings the version back). `?original` always shows the untouched page. |
| One visitor affects others | Versions exist only in that visitor's tab (sessionStorage). The server stores nothing. |

`guard.js` is a deny-list. It gives the model quick feedback and catches the obvious cases, but **the sandbox is the boundary**. The e2e tests include a probe version that hides every API name from the guard's regexes, for example `window["fet"+"ch"]`. The tests check that the sandbox blocks storage, cookies, fetch, XHR, parent access, `eval`, `Function`, WebRTC, WebSocket, Worker, external images and popups.

### Soft layer: "the CV information stays", enforced by the prompts

The author prompt (`server/lib/llm.mjs`) gives full creative freedom, and the page structure is not protected. "Make this cocktail themed" may give a bar menu where the jobs are drinks, unrecognisable as the original page. Looks, layouts, animations, 3D, canvas art and games are all fine.

The rule is about **information, not structure**:

- All the CV's facts must be in the page and reachable: the intro, the facts, every entry's organisation, role and dates, the email, GitHub and thesis links, and Impressum and Datenschutz.
- Facts are copied verbatim, nothing is invented, and themed framing around them is free.
- The model gets the CV verbatim (`CV_TEXT`), so it can rebuild the page from scratch. An e2e test keeps `CV_TEXT` in sync with `index.html`.
- Creative reveals are explicitly fine: a snake game that uncovers one entry per cherry, a fake desktop with windows, a marquee.

Three things back this up:

- the reviewer call;
- the browser's "missing CV texts" check, with one automatic fix;
- the visitor can always reset.

If a visitor asks to change what the CV says, the model keeps the content, says so in its note and still applies the design part of the wish.

## 4. Cost and abuse controls

All of these are enforced in the proxy, in this order:

| Control | Default |
|---|---|
| Kill switch | `MAGIC_ENABLED=0` |
| Origin allow-list (plus `Sec-Fetch-Site`) | `https://mlrjs.de` |
| Body size / prompt length | 64 KB / 280 characters |
| Per-IP rate limit (salted, daily-rotating hash, never the raw IP) | 4 per minute, 50 wishes per day; the browser's automatic "put the CV back" round has its own bucket of the same size, so it never eats a visitor's wishes |
| Global rate limit | 30 per minute, 600 per day |
| Concurrent requests | 4 |
| Daily spend cap (reserves the worst case before the call, counts real token usage after) | $1 per UTC day |
| Output size | 12,000 output tokens; css 12,000, html 8,000, js 16,000 characters; 70 s per model call |
| Model calls per wish | 2 (author + reviewer), at most 6 (one author retry; a cut-off review is asked once more) |

**Expected cost** with Claude Haiku 5.5 ($0.10 per million input tokens, $0.50 per million output tokens):

- a typical wish costs about $0.002 to $0.004;
- the worst case (two author and four reviewer calls at full size) is about $0.03;
- per IP, the limits allow 50 wishes and 50 fix rounds a day (about $0.20 at typical cost); the global cap of $1 a day holds whatever any single IP does;
- with `MAGIC_RETRY_MODEL=claude-sonnet-5-5`, first tries cost the same, a retried wish about $0.06 to $0.10, and the worst case reserved per request rises to about $0.20.

On top of this, set a monthly spend limit on a dedicated Anthropic workspace. That cap holds even if the proxy has a bug.

Prompts are never logged. The proxy logs only outcome, attempt count, size, duration and money spent.

## 5. Running it locally

Requirements: Node 22. Playwright with Chromium is needed only for the browser tests.

```bash
npm install                    # Tailwind + Prettier (the page)
npm ci --prefix server         # the proxy's only dependency: @anthropic-ai/sdk

npm run dev:proxy              # page + proxy on http://localhost:3000 with the MOCK model (no key)
ANTHROPIC_API_KEY=sk-ant-... node server/dev.mjs     # same, with the real model
```

The mock model (`server/lib/mock.mjs`) answers keywords such as dark, pink, green, serif, brutalist, centered, newspaper, snow, upside down, reset, and "snake"/"game" (a playable snake game with touch controls that reveals one CV entry per cherry). It also has test cases: `evil` (malicious code the guard must reject), `broken` (a syntax error), `hide the cv` (the reviewer rejects it), `reviewer-cutoff` (the reviewer's answer is always cut off: "review_failed"), `drop the intro` (the frame's CV check catches it), `too-big` (every author attempt is cut off: "too big"), `big-once` (only the first one is, the simpler retry fits) and `slowly` (takes 4 extra seconds, for typing and cancelling while a wish brews).

After changing classes in `src/index.html`, rebuild the CSS with `npx @tailwindcss/cli -i ./src/styles.css -o ./src/output.css`.

## 6. Configuration

All configuration is environment variables of the proxy (`server/magic-proxy.mjs`). Full table: [`server/README.md`](server/README.md#configuration-environment).

The ones that matter:

| Variable | Default | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | none | **Secret.** Without it, POST answers 503 and the first wish gets "the magic isn't set up on this server". |
| `MAGIC_ENABLED` | `1` | Kill switch. |
| `MAGIC_MOCK` | off | `1` uses the mock model, which needs no key. Handy for a preview environment. |
| `MAGIC_MODEL` | `claude-haiku-5-5` | Prices for Haiku, Sonnet and Opus 5.5 are built in; other models need the `PRICE_*` variables. |
| `MAGIC_RETRY_MODEL` | same as `MAGIC_MODEL` | Author model for the second attempt only (e.g. `claude-sonnet-5-5`). See `server/README.md` for the cost projection. |
| `MAGIC_THINKING` | `on` | `off` turns thinking off for every call; `on` keeps the model's default and turns it off only for the retry after a cut-off. |
| `METRICS_PORT` | `9464` | Prometheus `/metrics` on a separate port (`0` = off). Labels never carry wish text or IPs; see `server/README.md` for the metric list. |
| `ALLOWED_ORIGINS` | `https://mlrjs.de` | Add the preview host, e.g. `https://preview.mlrjs.de`. |
| `TRUST_PROXY` | `none` | Set `cloudflare` behind Cloudflare. Otherwise every visitor shares one IP for rate limiting. |
| `DAILY_BUDGET_USD` | `1` | |

The browser always calls `/api/magic` on the page's own origin. No frontend configuration is needed.

## 7. Deploying

There are two pieces.

1. **The static site.** `Dockerfile` builds `dist/` in a `node:22-alpine` stage (`scripts/build.mjs`: minify, size budget) and serves it with `lipanski/docker-static-website`, as before. The existing `docker-publish.yml` builds it.
2. **The proxy.** New: `server/Dockerfile`, built from the repository root:
   ```bash
   docker build -f server/Dockerfile -t ghcr.io/hypercookie/landing-magic-proxy .
   ```
   The image is `node:22-alpine`, runs as the non-root user `node`, listens on 8080 and has `/healthz`. It contains only `server/` and `src/magic/guard.js`.

Route `/api/magic` on the site's host to the proxy, like `/api/rack` today. Without that route, the chip still appears, but the first wish reports that the magic isn't set up. The rest of the page is unaffected.

Checklist for production (details and a NetworkPolicy example in [`server/README.md`](server/README.md#deploy-k3s)):

- [ ] A dedicated Anthropic workspace with a monthly spend limit, and an API key from it.
- [ ] `kubectl create secret generic magic-proxy --from-literal=ANTHROPIC_API_KEY=sk-ant-...`
- [ ] A Deployment with one replica (limits and budget are in memory), env from the secret, `TRUST_PROXY=cloudflare`, and `ALLOWED_ORIGINS` set.
- [ ] A security context: `runAsNonRoot`, `readOnlyRootFilesystem`, drop all capabilities.
- [ ] A NetworkPolicy: egress only to DNS and 443 (api.anthropic.com).
- [ ] An Ingress or IngressRoute: `/api/magic` goes to the proxy on 8080.
- [ ] Review the new Datenschutz section 6 (German draft, marked `ENTWURF` in the HTML) before going live.

**For a preview**, run the proxy with `MAGIC_MOCK=1` and no key, and add the preview host to `ALLOWED_ORIGINS`. Everything works end to end, with keyword answers.

CI: `.github/workflows/magic-proxy.yml` runs the unit tests, builds the proxy image and smoke-tests it with the mock. It doesn't push the image; publishing is left to you.

## 8. Tests

```bash
npm test                       # 45 unit tests (node:test), no browser, no key
node test/e2e/run.mjs          # 24 browser tests (Playwright, Chromium), mock model
SHOTS=/some/dir node test/e2e/run.mjs     # also keep the screenshots (never commit them: public repo)
node test/mocks/mocks.mjs http://localhost:3000 /some/dir   # the UX alternatives as screenshots
```

- **Unit tests** (`test/*.test.mjs`):
  - `guard`: around 60 adversarial inputs, plus lookalikes that must pass;
  - `pipeline`: retry, reviewer rejection, refusal, cut-off output and the simpler retry, "too big" after two cut-offs, unchanged versions skip the reviewer, syntax check, usage accounting;
  - `limits`: rate windows, budget, IP hashing;
  - `proxy`: origin, preflight, validation, 413, per-IP and global 429, forged `X-Forwarded-For`, budget, kill switch, concurrency, prompts never logged, cut-off log lines; metrics: privacy (a marker wish never shows up in `/metrics`), only on the metrics port, outcomes and counters;
  - `llm`: prompt fencing, prompt policies, the streamed size abort, thinking off per model for the retry (with a fake Anthropic client);
  - `sandbox`: CSP and srcdoc order and escaping.
- **E2E tests** (`test/e2e/run.mjs`):
  - they run against the built `dist/` (built first; `SITE_DIR=src` tests the sources);
  - the size budget, measured in the browser: page, wish window and one wish;
  - the default page is untouched and the feature loads on first use;
  - chip, then the wish window (focus, Esc, focus return), then version in the frame, then reload;
  - typing while the wish window is open or brewing never reaches the terminal (on the page and in the frame); cancel and Esc stop a brewing wish without changing anything;
  - the sandbox escape probe;
  - link routing;
  - undo, redo, reset (undoable) and compare;
  - malicious output rejected; the reviewer rejects a CV removal;
  - phone: after a game wish the bar stays inside the visible viewport and tappable even when the page underneath is scrolled (what iOS Safari does on a swipe), and with only the bar left it doesn't cover the page;
  - a hostile version (full-screen layer at the top z-index, `pointer-events:none`, page removed, keys swallowed, focus stealing, link and wish-window floods) can't break the bar or the wish window;
  - the missing-CV auto fix;
  - the frame's terminal opens the wish window, prefilled, never cast;
  - canvas effects;
  - the watchdog and `?original`;
  - phone and desktop, light and dark, no horizontal scroll.

## 9. Resetting, escape hatches and the kill switch

- **The visitor:**
  - **reset to original** in the bar; this is undoable;
  - or close the tab, since everything lives in sessionStorage;
  - or open `https://mlrjs.de/?original`, which always shows the untouched page.
- **Broken or frozen version:** on reload, the watchdog shows the original page. A version that loads but misbehaves can be undone from the bar, which lives outside the frame and can't be touched by generated code.
- **You (the operator):** set `MAGIC_ENABLED=0` (or scale the proxy to 0) and the feature is off within seconds. The static page doesn't depend on the proxy. To remove the feature completely, delete the chip in `index.html` and the `magic`/`wish`/`restyle` commands in `script.js`.

## 10. Files

| Path | What |
|---|---|
| `src/index.html` | + restyle chip, parent CSP meta (`frame-src 'self'`), inline "pending" flag so a saved version doesn't flash the original |
| `src/script.js` | + `magic`/`wish`/`restyle` commands, chip handler, restore on load, link handling inside the sandbox |
| `src/magic/guard.js` | Hard checks, shared by browser and proxy |
| `src/magic/sandbox.js` | Assets → srcdoc, CSP, bootstrap, iframe attributes |
| `src/magic/magic.js` | Version stack, bar, wish window (modal dialog), NDJSON client with cancel, watchdog |
| `server/magic-proxy.mjs` | HTTP proxy with all safeguards |
| `server/lib/llm.mjs` | Author and reviewer prompts, schemas, Anthropic calls |
| `server/lib/pipeline.mjs` | author → checks → reviewer → one retry |
| `server/lib/limits.mjs` | Rate limiter, budget, IP hashing |
| `server/lib/mock.mjs` | Keyword mock model |
| `server/lib/metrics.mjs` | Prometheus registry and the `magic_*` metrics, fixed label sets |
| `server/dev.mjs` | Local page + proxy on one origin |
| `server/Dockerfile`, `server/README.md` | Proxy image and operations docs |
| `test/` | Unit tests, e2e tests, UX mock generator |
| `src/datenschutz.html` | + section 6 "Restyle per Wunsch" and updated section 4 (draft, please review) |

## 11. Known limits and open decisions

- **Rate limits and budget are per process, in memory.** Run one replica. A restart resets the counters; the Anthropic workspace limit is the backstop.
- **The CV check is textual.** It checks that the CV's information is somewhere in the DOM, not that it is visible. That is deliberate, since games may hide parts until revealed; the reviewer judges reachability.
- **The automatic "put the CV back" retry counts against the visitor's rate limit.**
- **The guard is a deny-list and can be bypassed by obfuscation.** That only means the sandbox, not the guard, stops the code (see the probe test).
- **Haiku 5.5 is the default** for speed and cost. A bigger model gives more ambitious results (games) at a higher price per wish. Change `MAGIC_MODEL` and the `PRICE_*` variables.
- **The chip shows only when the magic is available** (Jannes, 2026-12-03). This costs one small `GET /api/magic` per page load, answered by this site's own server, no cookies, no data stored. Earlier the chip was always shown to keep the default page request-free.
- **The Datenschutz text is a draft.** Please verify the parts on third-country transfer and retention at Anthropic.
