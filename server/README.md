# "Make a wish" proxy

A small Node service behind `POST /api/magic`. A visitor's wish goes in. A new version of the page (`{ css, html, js }`) comes out, after it has passed the hard checks and a reviewer. The page shows the result only to that visitor, inside a sandboxed iframe (`src/magic/sandbox.js`).

The Anthropic API key lives only in this service's environment. It never appears in a prompt, a log line or the page.

## How a request goes

1. **Before any model call**, the proxy checks:
   - the kill switch;
   - the Origin allow-list;
   - JSON only, at most 64 KB;
   - the prompt is at most 280 characters;
   - the saved version the browser sends back passes the same hard checks;
   - the per-IP limit, then the global limit;
   - the concurrency cap;
   - the daily spend cap (it reserves the worst case first).
2. **The author** (Claude Haiku 5.5 by default) writes the complete version as structured JSON. The call has no tools, no code execution and no files.
3. **Hard checks** run `src/magic/guard.js`, the same code the browser runs, plus a parse-only JavaScript syntax check.
4. **The reviewer** (same model) checks two things: the CV is still all there and reachable, and nothing is harmful.
5. **One retry** follows if step 3 or 4 fails, with the problems as feedback. A second failure returns an error.
6. **The response streams as NDJSON**: `{"type":"stage",...}` lines, then one `{"type":"done","version":...,"note":...}` or `{"type":"error",...}` line.

Prompts are never logged. Visitor IPs are kept only as a salted hash, and the salt rotates daily. When an attempt is rejected, the log has a `magic retry reason="…"` line and the final `magic fail code=rejected` line carries the last reason (the reviewer's issue or the sandbox rule), with the wish itself and anything in quotes blanked out.

## Run locally

```bash
npm ci --prefix server
MAGIC_MOCK=1 node server/dev.mjs                         # page + proxy on :3000, mock model, no key needed
ANTHROPIC_API_KEY=... node server/dev.mjs                 # real model
npm test                                                  # unit tests
node test/e2e/run.mjs                                     # browser tests (Playwright), mock model
```

## Configuration (environment)

| Variable | Default | |
|---|---|---|
| `ANTHROPIC_API_KEY` | none | Required for the real model. Without it, POST answers 503. |
| `MAGIC_ENABLED` | `1` | `0` is the kill switch: the first wish gets "the magic is switched off right now". |
| `MAGIC_MODEL` | `claude-haiku-5-5` | Author (first attempt) and reviewer. |
| `MAGIC_RETRY_MODEL` | same as `MAGIC_MODEL` | Author model for the second attempt, after a rejection. E.g. `claude-sonnet-5-5`: the first try stays cheap, the hard cases get a stronger model. |
| `MAGIC_REVIEW` | `1` | `0` skips the reviewer call. This is cheaper but not recommended. |
| `MAGIC_MAX_OUTPUT_TOKENS` | `12000` | Caps the author's output tokens. |
| `MAGIC_MOCK` | off | `1` uses the keyword mock model, for demos and tests. |
| `ALLOWED_ORIGINS` | `https://mlrjs.de` | Comma separated. |
| `TRUST_PROXY` | `none` | `cloudflare` reads `CF-Connecting-IP`, `xff` reads `X-Forwarded-For`. Only set this behind that proxy. |
| `RATE_IP_PER_MIN` / `RATE_IP_PER_DAY` | `4` / `50` | Wishes per visitor. When the day is used up, `GET /api/magic` answers `limited: true` and the page says so. |
| `RATE_IP_FIX_PER_MIN` / `RATE_IP_FIX_PER_DAY` | same as above | Separate bucket for the browser's automatic "put the CV back" round (requests with `feedback`), so it doesn't eat the visitor's wishes. |
| `RATE_GLOBAL_PER_MIN` / `RATE_GLOBAL_PER_DAY` | `30` / `600` | |
| `MAX_CONCURRENT` | `4` | |
| `DAILY_BUDGET_USD` | `1` | Counted from real token usage. Resets at 00:00 UTC. |
| `PRICE_INPUT_PER_MTOK` / `PRICE_CACHED_PER_MTOK` / `PRICE_OUTPUT_PER_MTOK` | from the model | Prices in USD per million tokens for `MAGIC_MODEL`. Built in for `claude-haiku-5-5` (0.1 / 0.01 / 0.5), `claude-sonnet-5-5` (2 / 0.1 / 10) and `claude-opus-5-5` (4 / 0.2 / 20); set them for any other model. |
| `RETRY_PRICE_INPUT_PER_MTOK` / `RETRY_PRICE_CACHED_PER_MTOK` / `RETRY_PRICE_OUTPUT_PER_MTOK` | from the model | The same for `MAGIC_RETRY_MODEL`. An unknown retry model without these refuses to start, so the spend cap stays right. |

A typical request costs about $0.002 to $0.004: one author call and one review. The worst case, with a retry and re-asked reviews, is about $0.03. Per IP the defaults allow 50 wishes plus 50 fix rounds a day (about $0.20 at typical cost); everyone together can spend at most $1, whatever a single IP does.

`GET /api/magic` is the page's status check, made on every page load and after each wish: `{ available, limited, v }`. `available` is false when the kill switch is off, there is no model, the global daily request limit is reached or the budget has no room for one more worst-case request; the page then hides the whole feature. `limited` is true when this visitor's daily wishes are used up. No counts and nothing about the spend.

Every call is charged at its own model's price (cache writes at 1.25x input), and the spend cap reserves each request's worst case before it starts. With `MAGIC_RETRY_MODEL=claude-sonnet-5-5`:

| | Haiku only (default) | Sonnet retry |
|---|---|---|
| Wish that passes on the first try | ~$0.003 | ~$0.003 (unchanged) |
| Wish that needs the retry | ~$0.01 | ~$0.06 to $0.10 (the Sonnet author call is ~20x a Haiku one) |
| Worst case reserved per request | ~$0.03 | ~$0.20 |

So the $1 daily cap covers roughly 10 to 15 retried wishes a day with Sonnet, on top of the first tries; raise `DAILY_BUDGET_USD` if that's too few. The log line `magic ok attempts=2` counts how often the retry runs.

## Deploy (k3s)

Build from the repository root: `docker build -f server/Dockerfile -t ghcr.io/hypercookie/landing-magic-proxy .`

The image runs as a non-root user (`node`), listens on 8080 and has `/healthz`. Route `/api/magic` on the site's host to it, next to the static site, the same way as `/api/rack`.

Recommended:

- **Dedicated Anthropic workspace** for this key, with a monthly spend limit in the Console. This is the cap that holds even if this service has a bug.
- **Key as a Kubernetes Secret**, mounted as an env var only into this Deployment:
  ```bash
  kubectl create secret generic magic-proxy --from-literal=ANTHROPIC_API_KEY=sk-ant-...
  ```
- **One replica.** Rate limits and the budget are in memory, so a restart resets them.
- **Egress only to the Anthropic API** (NetworkPolicy, plus DNS):
  ```yaml
  apiVersion: networking.k8s.io/v1
  kind: NetworkPolicy
  metadata: { name: magic-proxy-egress }
  spec:
    podSelector: { matchLabels: { app: magic-proxy } }
    policyTypes: [Egress]
    egress:
      - to: [{ namespaceSelector: {}, podSelector: { matchLabels: { k8s-app: kube-dns } } }]
        ports: [{ port: 53, protocol: UDP }, { port: 53, protocol: TCP }]
      - ports: [{ port: 443, protocol: TCP }]   # api.anthropic.com; pin with an FQDN policy if your CNI supports it
  ```
- **Container hardening**: `readOnlyRootFilesystem: true`, `allowPrivilegeEscalation: false`, `capabilities: { drop: [ALL] }`, `runAsNonRoot: true`.
- **Behind Cloudflare**: set `TRUST_PROXY=cloudflare`. Otherwise every visitor shares one IP for rate limiting.
