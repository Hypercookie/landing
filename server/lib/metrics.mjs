// Prometheus metrics for the magic proxy, hand-written exposition (no dependency).
//
// Privacy, a hard rule: label values only ever come from small fixed sets declared here. Anything
// else becomes "other", so a prompt, note, reviewer issue, IP or IP hash can never end up in a
// label, whatever a caller passes. Prompts are tracked as counts and sizes only.

import process from "node:process";
import v8 from "node:v8";

const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
const num = (n) => (Number.isFinite(n) ? String(n) : n > 0 ? "+Inf" : n < 0 ? "-Inf" : "NaN");

class Metric {
    constructor(type, name, help, labels) {
        Object.assign(this, { type, name, help, labels }); // labels: { name: [allowed values] }
        this.series = new Map();
    }
    key(values = {}) {
        const out = {};
        for (const [l, allowed] of Object.entries(this.labels)) {
            const v = String(values[l] ?? "");
            out[l] = allowed.includes(v) ? v : "other";
        }
        return JSON.stringify(out);
    }
    static labelText(key, extra = "") {
        const o = JSON.parse(key);
        const parts = Object.entries(o).map(([k, v]) => `${k}="${esc(v)}"`);
        if (extra) parts.push(extra);
        return parts.length ? `{${parts.join(",")}}` : "";
    }
}

class Counter extends Metric {
    constructor(name, help, labels = {}) {
        super("counter", name, help, labels);
    }
    inc(values, by = 1) {
        if (!(by >= 0)) return;
        const k = this.key(values);
        this.series.set(k, (this.series.get(k) ?? 0) + by);
    }
    render() {
        return [...this.series].map(([k, v]) => `${this.name}${Metric.labelText(k)} ${num(v)}`);
    }
}

class Gauge extends Metric {
    constructor(name, help, labels = {}, collect = null) {
        super("gauge", name, help, labels);
        this.collect = collect;
    }
    set(values, v) {
        this.series.set(this.key(values), v);
    }
    render() {
        this.collect?.(this);
        return [...this.series].map(([k, v]) => `${this.name}${Metric.labelText(k)} ${num(v)}`);
    }
}

class Histogram extends Metric {
    constructor(name, help, labels = {}, buckets = []) {
        super("histogram", name, help, labels);
        this.buckets = [...buckets].sort((a, b) => a - b);
    }
    observe(values, v) {
        if (!Number.isFinite(v)) return;
        const k = this.key(values);
        let s = this.series.get(k);
        if (!s) this.series.set(k, (s = { counts: this.buckets.map(() => 0), sum: 0, count: 0 }));
        this.buckets.forEach((b, i) => v <= b && s.counts[i]++);
        s.sum += v;
        s.count++;
    }
    render() {
        const out = [];
        for (const [k, s] of this.series) {
            this.buckets.forEach((b, i) => out.push(`${this.name}_bucket${Metric.labelText(k, `le="${num(b)}"`)} ${s.counts[i]}`));
            out.push(`${this.name}_bucket${Metric.labelText(k, 'le="+Inf"')} ${s.count}`);
            out.push(`${this.name}_sum${Metric.labelText(k)} ${num(s.sum)}`);
            out.push(`${this.name}_count${Metric.labelText(k)} ${s.count}`);
        }
        return out;
    }
}

export class Registry {
    constructor() {
        this.metrics = [];
    }
    add(m) {
        this.metrics.push(m);
        return m;
    }
    counter(...a) {
        return this.add(new Counter(...a));
    }
    gauge(...a) {
        return this.add(new Gauge(...a));
    }
    histogram(...a) {
        return this.add(new Histogram(...a));
    }
    render() {
        const out = [];
        for (const m of this.metrics) {
            const lines = m.render();
            if (!lines.length && m.type !== "counter") continue;
            out.push(`# HELP ${m.name} ${m.help}`, `# TYPE ${m.name} ${m.type}`, ...lines);
        }
        return out.join("\n") + "\n";
    }
}

// The default process metrics (same names as prom-client's defaults, the commonly used subset).
function processMetrics(reg) {
    const start = Math.round(Date.now() / 1000 - process.uptime());
    reg.gauge("process_start_time_seconds", "Start time of the process since unix epoch in seconds.", {}, (g) => g.set({}, start));
    reg.add(
        Object.assign(new Counter("process_cpu_user_seconds_total", "Total user CPU time spent in seconds."), {
            render() {
                return [`process_cpu_user_seconds_total ${process.cpuUsage().user / 1e6}`];
            },
        }),
    );
    reg.add(
        Object.assign(new Counter("process_cpu_system_seconds_total", "Total system CPU time spent in seconds."), {
            render() {
                return [`process_cpu_system_seconds_total ${process.cpuUsage().system / 1e6}`];
            },
        }),
    );
    reg.add(
        Object.assign(new Counter("process_cpu_seconds_total", "Total user and system CPU time spent in seconds."), {
            render() {
                const u = process.cpuUsage();
                return [`process_cpu_seconds_total ${(u.user + u.system) / 1e6}`];
            },
        }),
    );
    reg.gauge("process_resident_memory_bytes", "Resident memory size in bytes.", {}, (g) => g.set({}, process.memoryUsage().rss));
    reg.gauge("nodejs_heap_size_total_bytes", "Process heap size from Node.js in bytes.", {}, (g) => g.set({}, process.memoryUsage().heapTotal));
    reg.gauge("nodejs_heap_size_used_bytes", "Process heap size used from Node.js in bytes.", {}, (g) => g.set({}, process.memoryUsage().heapUsed));
    reg.gauge("nodejs_external_memory_bytes", "Node.js external memory size in bytes.", {}, (g) => g.set({}, process.memoryUsage().external));
    reg.gauge("nodejs_heap_space_size_limit_bytes", "Heap size limit in bytes.", {}, (g) => g.set({}, v8.getHeapStatistics().heap_size_limit));
    reg.gauge("nodejs_active_handles_total", "Number of active libuv handles.", {}, (g) => g.set({}, process._getActiveHandles?.().length ?? 0));
    const ver = process.versions.node;
    reg.gauge("nodejs_version_info", "Node.js version info.", { version: [ver] }, (g) => g.set({ version: ver }, 1));
}

const KIND = ["wish", "fix"];
const OUTCOME = [
    "ok",
    "rejected",
    "refused",
    "too_long",
    "review_failed",
    "upstream_timeout",
    "upstream_busy",
    "upstream_error",
    "upstream_auth",
    "bad_request",
    "forbidden",
    "rate_limited_ip",
    "rate_limited_global",
    "busy",
    "budget",
    "disabled",
];
const ROLE = ["author", "reviewer"];
const CALL_RESULT = ["ok", "too_long", "refusal", "bad_output", "timeout", "rate_limited", "auth", "error"];
const TOKEN_TYPE = ["input", "cache_write", "cache_read", "output"];
export const GUARD_RULES = [
    "shape",
    "size",
    "control_chars",
    "css_style_close",
    "css_import",
    "css_external_url",
    "html_tag",
    "html_password",
    "html_external_src",
    "html_script_href",
    "html_external_url",
    "js_script_close",
    "js_api",
    "js_syntax",
];

// Maps a guard message to its fixed rule id (the message itself never becomes a label).
export function guardRule(msg) {
    const m = String(msg);
    if (/too long \(/.test(m)) return "size";
    if (/control characters/.test(m)) return "control_chars";
    if (/^css: must not contain <\/style/.test(m)) return "css_style_close";
    if (/^css: @import/.test(m)) return "css_import";
    if (/^css: url\(\)/.test(m)) return "css_external_url";
    if (/^html: <.*> is not allowed/.test(m)) return "html_tag";
    if (/^html: password/.test(m)) return "html_password";
    if (/^html: sources must not load/.test(m)) return "html_external_src";
    if (/^html: href must/.test(m)) return "html_script_href";
    if (/^html: url\(\)/.test(m)) return "html_external_url";
    if (/^js: must not contain <\/script/.test(m)) return "js_script_close";
    if (/^js: syntax error/.test(m)) return "js_syntax";
    if (/^js: .* is not available in the sandbox/.test(m)) return "js_api";
    if (/must be|unknown field/.test(m)) return "shape";
    return "other";
}

const s = (b) => [...b];

// settings: the proxy settings; state: getters for live values (budget, in-flight, limiters).
export function createMetrics(settings, state) {
    const reg = new Registry();
    processMetrics(reg);
    const MODELS = [...new Set([settings.model, settings.retryModel, "mock"])];
    const onOff = (b) => (b ? "on" : "off");

    const m = {
        registry: reg,
        requests: reg.counter("magic_requests_total", "POST /api/magic requests by kind and outcome.", { kind: KIND, outcome: OUTCOME }),
        duration: reg.histogram("magic_request_duration_seconds", "Duration of wish requests that reached the model.", { kind: KIND, outcome: OUTCOME }, [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120]),
        attempts: reg.histogram("magic_attempts", "Author attempts per request.", { kind: KIND, outcome: OUTCOME }, [1, 2]),
        retries: reg.counter("magic_retries_total", "Retries by reason.", { reason: ["guard", "reviewer", "too_long", "bad_output", "syntax"] }),
        verdicts: reg.counter("magic_reviewer_verdicts_total", "Reviewer verdicts.", { verdict: ["ok", "rejected", "cut_off", "error"] }),
        guard: reg.counter("magic_guard_rejections_total", "Versions rejected by the hard checks, by rule.", { rule: GUARD_RULES }),
        inFlight: reg.gauge("magic_in_flight", "Wish requests in flight.", {}, (g) => g.set({}, state.inFlight())),
        getAvailable: reg.counter("magic_get_available_total", "Status checks (GET /api/magic) by result.", { result: ["available", "limited", "unavailable"] }),
        calls: reg.counter("magic_model_calls_total", "Model calls by role, model and result.", { role: ROLE, model: MODELS, result: CALL_RESULT }),
        callDuration: reg.histogram("magic_model_call_duration_seconds", "Duration of model calls.", { role: ROLE, model: MODELS }, [0.5, 1, 2, 5, 10, 15, 20, 30, 45, 60, 90]),
        ttft: reg.histogram("magic_model_time_to_first_token_seconds", "Time to the first streamed token.", { role: ROLE, model: MODELS }, [0.25, 0.5, 1, 2, 3, 5, 10, 20]),
        tokens: reg.counter("magic_tokens_total", "Tokens by role, model and type.", { role: ROLE, model: MODELS, type: TOKEN_TYPE }),
        outputTokens: reg.histogram(
            "magic_output_tokens",
            "Output tokens per model call (how close calls get to the cut-off).",
            { role: ROLE, model: MODELS, result: CALL_RESULT },
            [250, 500, 1000, 2000, 3000, 4000, 6000, 8000, 10000, 12000, 16000, 20000].filter((b) => b < settings.maxOutputTokens).concat([settings.maxOutputTokens]),
        ),
        cost: reg.counter("magic_cost_usd_total", "Real spend from usage and prices, USD.", { role: ROLE, model: MODELS }),
        budgetSpent: reg.gauge("magic_budget_spent_usd", "Spend today, USD.", {}, (g) => g.set({}, state.budget().spent)),
        budgetReserved: reg.gauge("magic_budget_reserved_usd", "Worst case reserved for requests in flight, USD.", {}, (g) => g.set({}, state.budget().reserved)),
        budgetLimit: reg.gauge("magic_budget_limit_usd", "Daily spend cap, USD.", {}, (g) => g.set({}, state.budget().dailyUsd)),
        budgetExhausted: reg.counter("magic_budget_exhausted_total", "Requests refused because the daily budget had no room."),
        promptChars: reg.histogram("magic_prompt_chars", "Wish length in characters.", { kind: KIND }, [10, 25, 50, 100, 150, 200, 280]),
        versionBytes: reg.histogram("magic_version_bytes", "Size of returned versions by part.", { part: ["css", "html", "js"] }, [0, 500, 1000, 2000, 4000, 8000, 12000, 16000]),
        chainDepth: reg.histogram("magic_version_chain_depth", "Wishes in a row (versions on the visitor's stack).", {}, [0, 1, 2, 3, 5, 8, 13, 21, 30]),
        device: reg.counter("magic_device_total", "Devices wishes come from.", { form: ["phone", "desktop"], input: ["touch", "mouse"], scheme: ["light", "dark", "unknown"] }),
        rateLimited: reg.counter("magic_rate_limited_total", "Requests refused by a rate limit.", { bucket: ["ip", "ip_fix", "global"], scope: ["minute", "day"] }),
        limiterKeys: reg.gauge("magic_rate_limiter_keys", "Distinct visitors tracked by a rate limiter (a count only).", { bucket: ["ip", "ip_fix", "global"] }, (g) => {
            for (const [b, n] of Object.entries(state.limiterKeys())) g.set({ bucket: b }, n);
        }),
    };
    const info = {
        version: [String(settings.buildVersion ?? "dev")],
        model: MODELS,
        retry_model: MODELS,
        review: ["on", "off"],
        mock: ["on", "off"],
        enabled: ["on", "off"],
    };
    reg.gauge("magic_build_info", "Build and configuration.", info, (g) =>
        g.set(
            {
                version: String(settings.buildVersion ?? "dev"),
                model: settings.model,
                retry_model: settings.retryModel,
                review: onOff(settings.review),
                mock: onOff(settings.mock),
                enabled: onOff(settings.enabled),
            },
            1,
        ),
    );
    const LIMITS = {
        ip_per_min: settings.rate.ipMinute,
        ip_per_day: settings.rate.ipDay,
        fix_per_min: settings.rate.fixMinute,
        fix_per_day: settings.rate.fixDay,
        global_per_min: settings.rate.globalMinute,
        global_per_day: settings.rate.globalDay,
        max_concurrent: settings.maxConcurrent,
        max_output_tokens: settings.maxOutputTokens,
        max_prompt_chars: settings.maxPrompt,
    };
    reg.gauge("magic_config_limit", "Configured limits.", { name: s(Object.keys(LIMITS)) }, (g) => {
        for (const [k, v] of Object.entries(LIMITS)) g.set({ name: k }, v);
    });
    return m;
}
