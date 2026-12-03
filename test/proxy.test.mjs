import test from "node:test";
import assert from "node:assert/strict";
import { createProxy, settingsFromEnv, reason } from "../server/magic-proxy.mjs";
import { createMockLlm } from "../server/lib/mock.mjs";
import { emptyVersion } from "../src/magic/guard.js";

const ORIGIN = "https://mlrjs.de";

async function start(env = {}, opts = {}) {
    const settings = settingsFromEnv({ ALLOWED_ORIGINS: ORIGIN, ...env });
    const p = createProxy(settings, { llm: createMockLlm({ delayMs: 0 }), log: () => {}, ...opts });
    await new Promise((r) => p.server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${p.server.address().port}`;
    return { ...p, url, close: () => new Promise((r) => p.server.close(r)) };
}

const post = (url, body, headers = {}) =>
    fetch(url + "/api/magic", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });

const lines = async (res) =>
    (await res.text())
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));

test("settings: safe defaults", () => {
    const s = settingsFromEnv({});
    assert.equal(s.enabled, true);
    assert.equal(s.mock, false);
    assert.deepEqual(s.allowedOrigins, ["https://mlrjs.de"]);
    assert.equal(s.trustProxy, "none");
    assert.equal(s.dailyBudgetUsd, 1);
    assert.equal(settingsFromEnv({ MAGIC_ENABLED: "0" }).enabled, false);
    assert.equal(settingsFromEnv({ DAILY_BUDGET_USD: "abc" }).dailyBudgetUsd, 1);
});

test("streams stages and a valid version", async () => {
    const p = await start();
    try {
        const res = await post(p.url, { prompt: "make it pink", version: emptyVersion(), device: { w: 390, h: 844, touch: true, mobile: true } });
        assert.equal(res.status, 200);
        assert.match(res.headers.get("content-type"), /ndjson/);
        assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN);
        assert.equal(res.headers.get("cache-control"), "no-store");
        const ls = await lines(res);
        assert.ok(ls.some((l) => l.type === "stage" && l.stage === "reviewing"));
        const done = ls.at(-1);
        assert.equal(done.type, "done");
        assert.match(done.version.css, /e83e8c/);
        assert.equal(p.stats.ok, 1);
        assert.ok(p.budget.status().spentUsd > 0);
    } finally {
        await p.close();
    }
});

test("rejected output ends with an error line, not a version", async () => {
    const p = await start();
    try {
        const ls = await lines(await post(p.url, { prompt: "evil", version: emptyVersion() }));
        assert.equal(ls.at(-1).type, "error");
        assert.equal(ls.at(-1).error, "rejected");
        assert.ok(!ls.some((l) => l.type === "done"));
    } finally {
        await p.close();
    }
});

test("origin allow-list, cross-site fetch metadata, preflight", async () => {
    const p = await start();
    try {
        assert.equal((await post(p.url, { prompt: "x", version: emptyVersion() }, { Origin: "https://evil.example" })).status, 403);
        assert.equal((await post(p.url, { prompt: "x", version: emptyVersion() }, { Origin: "" })).status, 403);
        assert.equal((await post(p.url, { prompt: "x", version: emptyVersion() }, { "Sec-Fetch-Site": "cross-site" })).status, 403);
        const pre = await fetch(p.url + "/api/magic", { method: "OPTIONS", headers: { Origin: ORIGIN } });
        assert.equal(pre.status, 204);
        assert.equal((await fetch(p.url + "/api/magic", { method: "OPTIONS", headers: { Origin: "https://evil.example" } })).status, 403);
        assert.equal((await fetch(p.url + "/api/magic", { method: "PUT", headers: { Origin: ORIGIN } })).status, 405);
        assert.equal((await fetch(p.url + "/nope")).status, 404);
        assert.equal((await fetch(p.url + "/healthz")).status, 200);
    } finally {
        await p.close();
    }
});

test("input validation", async () => {
    const p = await start();
    try {
        const v = emptyVersion();
        const status = async (body, h) => (await post(p.url, body, h)).status;
        assert.equal(await status({ prompt: "x", version: v }, { "Content-Type": "text/plain" }), 415);
        assert.equal(await status("{not json"), 400);
        assert.equal(await status({ prompt: "x".repeat(70000), version: v }), 413);
        assert.equal(await status([1]), 400);
        assert.equal(await status({ prompt: "x", version: v, apiKey: "x" }), 400);
        assert.equal(await status({ prompt: "   ", version: v }), 400);
        assert.equal(await status({ prompt: "x".repeat(281), version: v }), 400);
        assert.equal(await status({ prompt: "x", version: { ...v, js: "fetch('/x')" } }), 400, "the saved version must pass the guard too");
        assert.equal(await status({ prompt: "x", version: { ...v, extra: 1 } }), 400);
        assert.equal(await status({ prompt: "x", version: v, feedback: 5 }), 400);
    } finally {
        await p.close();
    }
});

test("per-IP limit answers 429 with Retry-After; global limit protects everyone", async () => {
    const p = await start({ RATE_IP_PER_MIN: "2", RATE_GLOBAL_PER_MIN: "3" });
    try {
        const v = emptyVersion();
        assert.equal((await post(p.url, { prompt: "pink", version: v })).status, 200);
        assert.equal((await post(p.url, { prompt: "pink", version: v })).status, 200);
        const r = await post(p.url, { prompt: "pink", version: v });
        assert.equal(r.status, 429);
        assert.ok(Number(r.headers.get("retry-after")) > 0);
        assert.equal((await r.json()).error, "rate_limited");
    } finally {
        await p.close();
    }
    const q = await start({ RATE_IP_PER_MIN: "10", RATE_GLOBAL_PER_MIN: "1", TRUST_PROXY: "cloudflare" });
    try {
        const v = emptyVersion();
        assert.equal((await post(q.url, { prompt: "pink", version: v }, { "CF-Connecting-IP": "198.51.100.1" })).status, 200);
        const r = await post(q.url, { prompt: "pink", version: v }, { "CF-Connecting-IP": "198.51.100.2" });
        assert.equal(r.status, 429);
        assert.equal((await r.json()).error, "busy");
    } finally {
        await q.close();
    }
});

test("forged forwarding headers are ignored unless the proxy is trusted", async () => {
    const p = await start({ RATE_IP_PER_MIN: "1" });
    try {
        const v = emptyVersion();
        assert.equal((await post(p.url, { prompt: "pink", version: v }, { "X-Forwarded-For": "1.1.1.1" })).status, 200);
        assert.equal((await post(p.url, { prompt: "pink", version: v }, { "X-Forwarded-For": "2.2.2.2" })).status, 429);
    } finally {
        await p.close();
    }
});

test("daily budget: GET reports unavailable, POST answers 503", async () => {
    const p = await start({ DAILY_BUDGET_USD: "0.001" });
    try {
        const g = await (await fetch(p.url + "/api/magic", { headers: { Origin: ORIGIN } })).json();
        assert.equal(g.available, false);
        const r = await post(p.url, { prompt: "pink", version: emptyVersion() });
        assert.equal(r.status, 503);
        assert.equal((await r.json()).error, "budget");
    } finally {
        await p.close();
    }
});

test("kill switch and missing key", async () => {
    const p = await start({ MAGIC_ENABLED: "0" });
    try {
        assert.equal((await post(p.url, { prompt: "pink", version: emptyVersion() })).status, 503);
        assert.equal((await (await fetch(p.url + "/api/magic")).json()).available, false);
    } finally {
        await p.close();
    }
    const settings = settingsFromEnv({ ALLOWED_ORIGINS: ORIGIN, ANTHROPIC_API_KEY: "" });
    const q = createProxy(settings, { log: () => {} });
    await new Promise((r) => q.server.listen(0, "127.0.0.1", r));
    try {
        const r = await post(`http://127.0.0.1:${q.server.address().port}`, { prompt: "pink", version: emptyVersion() });
        assert.equal(r.status, 503);
    } finally {
        await new Promise((r) => q.server.close(r));
    }
});

test("concurrency cap", async () => {
    let release;
    const gate = new Promise((r) => (release = r));
    const slow = { author: async () => (await gate, { data: { note: "", css: "", html: "", js: "" }, usage: {} }), review: async () => ({ data: { ok: true, issue: "" }, usage: {} }) };
    const p = await start({ MAX_CONCURRENT: "1", RATE_IP_PER_MIN: "10" }, { llm: slow });
    try {
        const first = post(p.url, { prompt: "a", version: emptyVersion() });
        await new Promise((r) => setTimeout(r, 50));
        const second = await post(p.url, { prompt: "b", version: emptyVersion() });
        assert.equal(second.status, 429);
        release();
        assert.equal((await first).status, 200);
    } finally {
        await p.close();
    }
});

test("prompts are never logged", async () => {
    const logged = [];
    const p = await start({}, { log: (m) => logged.push(m) });
    try {
        await lines(await post(p.url, { prompt: "secret-wish-123 pink", version: emptyVersion() }));
        assert.ok(logged.length);
        assert.ok(!logged.join("\n").includes("secret-wish-123"));
    } finally {
        await p.close();
    }
});

test("a CSS-only first wish passes review and comes back as a version", async () => {
    const p = await start();
    try {
        const out = await lines(
            await post(p.url, { prompt: "make the page dark green with a serif font", version: emptyVersion(), device: { w: 1440, h: 900, touch: false, mobile: false, dark: false } }),
        );
        const done = out.find((l) => l.type === "done");
        assert.ok(done, JSON.stringify(out));
        assert.ok(done.version.css && !done.version.html && !done.version.js, "css only");
    } finally {
        await p.close();
    }
});

test("reject reasons are logged for the operator, without the visitor's words", async () => {
    const logged = [];
    const p = await start({}, { log: (m) => logged.push(m) });
    try {
        const out = await lines(await post(p.url, { prompt: "secret-wish-456 pink reviewer-reject", version: emptyVersion() }));
        assert.equal(out.at(-1).error, "rejected");
        const text = logged.join("\n");
        assert.match(text, /magic retry reason="Mock reviewer rejects on purpose\."/);
        assert.match(text, /magic fail code=rejected .* reason="Mock reviewer rejects on purpose\."/);
        assert.ok(!text.includes("secret-wish-456"));
    } finally {
        await p.close();
    }
    assert.equal(reason('Text "make it pink" is wrong', "make it pink"), JSON.stringify("Text […] is wrong"));
    assert.equal(reason("the wish make it pink removes the CV", "make it pink"), JSON.stringify("the wish [wish] removes the CV"));
});

test("a reviewer that keeps getting cut off: the visitor sees a hiccup, the log the real cause", async () => {
    const logged = [];
    const p = await start({}, { log: (m) => logged.push(m) });
    try {
        const out = await lines(await post(p.url, { prompt: "pink reviewer-cutoff", version: emptyVersion() }));
        assert.equal(out.at(-1).error, "review_failed");
        assert.match(out.at(-1).message, /stumbled/);
        assert.match(logged.join("\n"), /magic fail code=review_failed .* reason="reviewer answer cut off \(max tokens\)"/);
    } finally {
        await p.close();
    }
});

test("retry model: off by default, configurable, priced per model, unknown models need prices", () => {
    const d = settingsFromEnv({});
    assert.equal(d.retryModel, "claude-haiku-5-5");
    assert.deepEqual(d.retryPrice, d.price);
    const s = settingsFromEnv({ MAGIC_RETRY_MODEL: "claude-sonnet-5-5" });
    assert.equal(s.model, "claude-haiku-5-5");
    assert.equal(s.retryModel, "claude-sonnet-5-5");
    assert.deepEqual(s.retryPrice, { input: 2, cached: 0.1, output: 10 });
    assert.deepEqual(s.price, { input: 0.1, cached: 0.01, output: 0.5 }, "the first attempt stays on the cheap model");
    assert.equal(settingsFromEnv({ MAGIC_RETRY_MODEL: "claude-sonnet-5-5", RETRY_PRICE_OUTPUT_PER_MTOK: "12" }).retryPrice.output, 12);
    assert.throws(() => settingsFromEnv({ MAGIC_RETRY_MODEL: "claude-unknown" }), /RETRY_PRICE_INPUT_PER_MTOK/);
    // an unknown main model keeps the old behaviour (Haiku prices unless PRICE_* is set)
    assert.deepEqual(settingsFromEnv({ MAGIC_MODEL: "claude-custom" }).retryPrice, { input: 0.1, cached: 0.01, output: 0.5 });
});

test("spend accounting charges each call at its own model's price", async () => {
    const usage = (model) => ({ model, input: 1000, written: 0, cached: 0, output: 1000 });
    let attempt2 = null;
    const llm = {
        author: async (input) => {
            if (input.attempt === 2) attempt2 = input;
            return input.attempt === 1
                ? { data: { note: "a", css: "body{color:red}", html: "", js: "" }, usage: usage("claude-haiku-5-5") }
                : { data: { note: "b", css: "body{color:blue}", html: "", js: "" }, usage: usage("claude-sonnet-5-5") };
        },
        review: async (input) => ({ data: input.version.css.includes("red") ? { ok: false, issue: "try blue" } : { ok: true, issue: "" }, usage: usage("claude-haiku-5-5") }),
    };
    const p = await start({ MAGIC_RETRY_MODEL: "claude-sonnet-5-5" }, { llm });
    try {
        const out = await lines(await post(p.url, { prompt: "pink", version: emptyVersion() }));
        assert.equal(out.at(-1).type, "done");
        assert.ok(attempt2, "the pipeline tells the author which attempt it is");
        // 3 haiku calls (author, review, review) + 1 sonnet call: 3 * 0.0006 + 0.012
        const spent = p.budget.status().spentUsd;
        assert.ok(Math.abs(spent - 0.0138) < 0.0001, `spent ${spent}`);
    } finally {
        await p.close();
    }
});

test("the automatic CV-fix round doesn't count against the visitor's daily wishes", async () => {
    const p = await start({ RATE_IP_PER_DAY: "1", RATE_IP_FIX_PER_DAY: "1" });
    try {
        assert.equal((await lines(await post(p.url, { prompt: "pink", version: emptyVersion() }))).at(-1).type, "done");
        const fix = await post(p.url, { prompt: "pink", version: emptyVersion(), feedback: "put the intro back" });
        assert.equal(fix.status, 200, "the fix round still runs after the last wish of the day");
        await lines(fix);
        assert.equal((await post(p.url, { prompt: "green", version: emptyVersion() })).status, 429, "wishes keep their own limit");
        assert.equal((await post(p.url, { prompt: "green", version: emptyVersion(), feedback: "again" })).status, 429, "fix rounds are limited too");
    } finally {
        await p.close();
    }
    assert.equal(settingsFromEnv({}).rate.ipDay, 50);
});

test("GET status: two booleans, no counts; limited once this visitor's day is used up; off when switched off", async () => {
    const p = await start({ RATE_IP_PER_DAY: "1" });
    try {
        const s1 = await (await fetch(p.url + "/api/magic")).json();
        assert.deepEqual(s1, { available: true, limited: false, v: 2 });
        await lines(await post(p.url, { prompt: "pink", version: emptyVersion() }));
        const s2 = await (await fetch(p.url + "/api/magic")).json();
        assert.deepEqual(s2, { available: true, limited: true, v: 2 });
    } finally {
        await p.close();
    }
    const off = await start({ MAGIC_ENABLED: "0" });
    try {
        assert.deepEqual(await (await fetch(off.url + "/api/magic")).json(), { available: false, limited: false, v: 2 });
    } finally {
        await off.close();
    }
});

// ---------------------------------------------------------------------------------------------
// Metrics

async function startWithMetrics(env = {}, opts = {}) {
    const p = await start(env, opts);
    await new Promise((r) => p.metricsServer.listen(0, "127.0.0.1", r));
    const murl = `http://127.0.0.1:${p.metricsServer.address().port}`;
    const scrape = async () => (await fetch(murl + "/metrics")).text();
    const close0 = p.close;
    return { ...p, murl, scrape, close: async () => (await close0(), await new Promise((r) => p.metricsServer.close(r))) };
}

test("settings: metrics port, thinking", () => {
    assert.equal(settingsFromEnv({}).metricsPort, 9464);
    assert.equal(settingsFromEnv({ METRICS_PORT: "0" }).metricsPort, 0);
    assert.equal(settingsFromEnv({}).thinking, true);
    assert.equal(settingsFromEnv({ MAGIC_THINKING: "off" }).thinking, false);
});

test("metrics privacy: a wish's text, the reviewer's issue and the IP never reach /metrics", async () => {
    const MARK = "zq-marker-7731";
    const p = await startWithMetrics({ TRUST_PROXY: "xff" });
    try {
        const xff = { "X-Forwarded-For": "203.0.113.77" };
        await lines(await post(p.url, { prompt: `make it pink ${MARK}`, version: emptyVersion(), device: { w: 390, h: 844, touch: true, mobile: true, dark: true }, depth: 3 }, xff));
        await lines(await post(p.url, { prompt: `${MARK} pink reviewer-reject`, version: emptyVersion(), feedback: `fix ${MARK}` }, xff));
        await lines(await post(p.url, { prompt: `${MARK} evil`, version: emptyVersion() }, xff));
        await post(p.url, { prompt: MARK.repeat(40), version: emptyVersion() }, xff); // too long: bad_request
        await fetch(p.url + "/api/magic", { headers: xff });
        const text = await p.scrape();
        for (const secret of [MARK, "203.0.113.77", "Mock reviewer", "pink"]) assert.ok(!text.includes(secret), `${secret} leaked into /metrics`);
        // every label value is from a fixed set: no free text, nothing that looks like a hash
        for (const m of text.matchAll(/="([^"]*)"/g)) assert.ok(!/^[0-9a-f]{16,}$/.test(m[1]) && m[1].length < 40, `odd label value ${m[1]}`);
        assert.match(text, /magic_requests_total\{kind="wish",outcome="ok"\} 1/);
        assert.match(text, /magic_requests_total\{kind="fix",outcome="rejected"\} 1/);
        assert.match(text, /magic_requests_total\{kind="wish",outcome="rejected"\} 1/);
        assert.match(text, /magic_requests_total\{kind="wish",outcome="bad_request"\} 1/);
        assert.match(text, /magic_retries_total\{reason="reviewer"\} 1/);
        assert.match(text, /magic_retries_total\{reason="guard"\} 1/);
        assert.match(text, /magic_reviewer_verdicts_total\{verdict="rejected"\} 2/);
        assert.match(text, /magic_guard_rejections_total\{rule="css_external_url"\} \d/);
        assert.match(text, /magic_model_calls_total\{role="author",model="mock",result="ok"\} \d/);
        assert.match(text, /magic_tokens_total\{role="author",model="mock",type="output"\} \d/);
        assert.match(text, /magic_cost_usd_total\{role="reviewer",model="mock"\} [\d.e-]+/);
        assert.match(text, /magic_device_total\{form="phone",input="touch",scheme="dark"\} 1/);
        assert.match(text, /magic_version_chain_depth_count 1/);
        assert.match(text, /magic_prompt_chars_bucket\{kind="wish",le="25"\} 1/);
        assert.match(text, /magic_get_available_total\{result="available"\} 1/);
        assert.match(text, /magic_in_flight 0/);
        assert.match(text, /magic_budget_limit_usd 1/);
        assert.match(text, /magic_rate_limiter_keys\{bucket="ip"\} 1/);
        assert.match(text, /magic_build_info\{version="dev",model="claude-haiku-5-5",retry_model="claude-haiku-5-5",review="on",mock="off",enabled="on"\} 1/);
        assert.match(text, /magic_config_limit\{name="max_prompt_chars"\} 280/);
        assert.match(text, /process_resident_memory_bytes \d+/);
        assert.match(text, /# TYPE magic_request_duration_seconds histogram/);
    } finally {
        await p.close();
    }
});

test("metrics are never served on the public port, and only GET /metrics on the metrics port", async () => {
    const p = await startWithMetrics();
    try {
        assert.equal((await fetch(p.url + "/metrics")).status, 404);
        assert.equal((await fetch(p.url + "/api/magic/metrics")).status, 404);
        assert.equal((await fetch(p.murl + "/api/magic")).status, 404);
        assert.equal((await fetch(p.murl + "/metrics", { method: "POST" })).status, 404);
        const r = await fetch(p.murl + "/metrics");
        assert.match(r.headers.get("content-type"), /text\/plain; version=0\.0\.4/);
    } finally {
        await p.close();
    }
});

test("cut-offs: logged with output tokens and text length (no wish text), counted, and a 'too big' message", async () => {
    const logged = [];
    const p = await startWithMetrics({}, { log: (m) => logged.push(m) });
    try {
        const out = await lines(await post(p.url, { prompt: "secret-wish-9 too-big", version: emptyVersion() }));
        assert.equal(out.at(-1).error, "too_long");
        assert.match(out.at(-1).message, /too big\. try a simpler one/);
        const text = logged.join("\n");
        assert.match(text, /magic cutoff role=author model=mock result=too_long output_tokens=800 text_chars=120/);
        assert.match(text, /magic fail code=too_long/);
        assert.ok(!text.includes("secret-wish-9"));
        const once = await lines(await post(p.url, { prompt: "pink big-once", version: emptyVersion() }));
        assert.equal(once.at(-1).type, "done", "the simpler retry fits");
        const m = await p.scrape();
        assert.match(m, /magic_requests_total\{kind="wish",outcome="too_long"\} 1/);
        assert.match(m, /magic_retries_total\{reason="too_long"\} 2/);
        assert.match(m, /magic_model_calls_total\{role="author",model="mock",result="too_long"\} 3/);
        assert.match(m, /magic_attempts_bucket\{kind="wish",outcome="ok",le="1"\} 0/);
    } finally {
        await p.close();
    }
});

test("early refusals are counted by outcome", async () => {
    const p = await startWithMetrics({ RATE_IP_PER_MIN: "1" });
    try {
        await lines(await post(p.url, { prompt: "pink", version: emptyVersion() }));
        assert.equal((await post(p.url, { prompt: "pink", version: emptyVersion() })).status, 429);
        assert.equal((await post(p.url, { prompt: "pink", version: emptyVersion() }, { Origin: "https://evil.example" })).status, 403);
        const m = await p.scrape();
        assert.match(m, /magic_requests_total\{kind="wish",outcome="rate_limited_ip"\} 1/);
        assert.match(m, /magic_rate_limited_total\{bucket="ip",scope="minute"\} 1/);
        assert.match(m, /magic_requests_total\{kind="wish",outcome="forbidden"\} 1/);
    } finally {
        await p.close();
    }
});
