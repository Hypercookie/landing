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
5. **One retry** follows if step 3 or 4 fails, with the problems as feedback. A second failure returns an error. A version identical to the one sent (a request that isn't a design wish, answered in the note) skips the reviewer.
   - **Cut-offs**: the author's stream is stopped as soon as its text passes what the size limits allow (css + html + js, JSON-escaped: about 46k characters), instead of running on into `MAGIC_MAX_OUTPUT_TOKENS`. A cut-off (that, `max_tokens`, or invalid JSON) makes the retry ask for "a simpler version of the wish: fewer features, shorter code" and run **without thinking** (`MAGIC_RETRY_MODEL` if set). If both attempts are cut off, the visitor sees "that wish was too big. try a simpler one." instead of the generic message. After 30 s the page's progress reads "this one is big, still working…".
6. **The response streams as NDJSON**: `{"type":"stage",...}` lines, then one `{"type":"done","version":...,"note":...}` or `{"type":"error",...}` line.

Prompts are never logged. Visitor IPs are kept only as a salted hash, and the salt rotates daily. When an attempt is rejected, the log has a `magic retry reason="…"` line and the final `magic fail code=rejected` line carries the last reason (the reviewer's issue or the sandbox rule), with the wish itself and anything in quotes blanked out. Every cut-off model call logs `magic cutoff role=author|reviewer model=… result=too_long|bad_output output_tokens=N text_chars=N ms=N`: many output tokens for few characters means thinking used up the budget.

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
| `MAGIC_MAX_OUTPUT_TOKENS` | `12000` | Caps the author's output tokens (thinking included). The answer itself is also capped by characters (see Cut-offs above). |
| `MAGIC_THINKING` | `on` | `on`: the model's default thinking (adaptive, effort low); only the retry after a cut-off runs without it. `off`: no thinking on any call (Haiku 5.5: `disabled`, Sonnet 5.5: `between_tools`; other models keep their default). |
| `METRICS_PORT` | `9464` | Prometheus `GET /metrics` on its own port, never on the public one. `0` switches it off. No auth: restrict it with a NetworkPolicy. |
| `MAGIC_BUILD_VERSION` | `dev` | The `version` label of `magic_build_info`. |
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

## Metrics

`GET /metrics` on `METRICS_PORT` (default 9464), Prometheus text format, hand-written (no dependency), with the usual process metrics (`process_cpu_*`, `process_resident_memory_bytes`, `process_start_time_seconds`, `nodejs_heap_*`, `nodejs_version_info`, …).

**Privacy.** Label values only ever come from small fixed sets declared in `server/lib/metrics.mjs`; anything else becomes `other`. Prompts, notes, feedback, reviewer issues, IPs and IP hashes are never labels. Wishes are tracked as counts and sizes only. A unit test sends a wish with a marker string and checks that it never appears in `/metrics`.

| Metric | Type | Labels |
|---|---|---|
| `magic_requests_total` | counter | `kind`=wish\|fix, `outcome`=ok\|rejected\|refused\|too_long\|review_failed\|upstream_timeout\|upstream_busy\|upstream_error\|upstream_auth\|bad_request\|forbidden\|rate_limited_ip\|rate_limited_global\|busy\|budget\|disabled |
| `magic_request_duration_seconds` | histogram (1 … 120 s) | `kind`, `outcome` (requests that reached the model) |
| `magic_attempts` | histogram (1, 2) | `kind`, `outcome` |
| `magic_retries_total` | counter | `reason`=guard\|reviewer\|too_long\|bad_output\|syntax |
| `magic_reviewer_verdicts_total` | counter | `verdict`=ok\|rejected\|cut_off\|error |
| `magic_guard_rejections_total` | counter | `rule` (fixed guard rule ids: size, css_import, css_external_url, html_tag, js_api, js_syntax, …) |
| `magic_in_flight` | gauge | |
| `magic_get_available_total` | counter | `result`=available\|limited\|unavailable |
| `magic_model_calls_total` | counter | `role`=author\|reviewer, `model`, `result`=ok\|too_long\|refusal\|bad_output\|timeout\|rate_limited\|auth\|error |
| `magic_model_call_duration_seconds` | histogram | `role`, `model` |
| `magic_model_time_to_first_token_seconds` | histogram | `role`, `model` (first answer token, after any thinking) |
| `magic_tokens_total` | counter | `role`, `model`, `type`=input\|cache_write\|cache_read\|output |
| `magic_output_tokens` | histogram (up to `MAGIC_MAX_OUTPUT_TOKENS`) | `role`, `model`, `result` |
| `magic_cost_usd_total` | counter | `role`, `model` |
| `magic_budget_spent_usd`, `magic_budget_reserved_usd`, `magic_budget_limit_usd` | gauges | |
| `magic_budget_exhausted_total` | counter | |
| `magic_prompt_chars` | histogram (10 … 280) | `kind` |
| `magic_version_bytes` | histogram | `part`=css\|html\|js |
| `magic_version_chain_depth` | histogram | (wishes in a row; the page sends the count as `depth`) |
| `magic_device_total` | counter | `form`=phone\|desktop, `input`=touch\|mouse, `scheme`=light\|dark\|unknown |
| `magic_rate_limited_total` | counter | `bucket`=ip\|ip_fix\|global, `scope`=minute\|day |
| `magic_rate_limiter_keys` | gauge | `bucket` (distinct visitors, a count only) |
| `magic_build_info` | gauge = 1 | `version`, `model`, `retry_model`, `review`, `mock`, `enabled` (on\|off) |
| `magic_config_limit` | gauge | `name`=ip_per_min\|ip_per_day\|fix_per_min\|fix_per_day\|global_per_min\|global_per_day\|max_concurrent\|max_output_tokens\|max_prompt_chars |

`model` is the real model id (`MAGIC_MODEL`, `MAGIC_RETRY_MODEL`, or `mock`). `magic_prompt_category_total` from the brief is not implemented: it would need the author to return a category, and a category is not worth the extra output.

## Deploy (k3s)

Build from the repository root: `docker build -f server/Dockerfile -t ghcr.io/hypercookie/landing-magic-proxy .`

The image runs as a non-root user (`node`), listens on 8080 and has `/healthz`; metrics are on 9464 (scrape that port from inside the cluster only). Route `/api/magic` on the site's host to it, next to the static site, the same way as `/api/rack`.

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
