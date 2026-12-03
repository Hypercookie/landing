// HTTP proxy for the page's "restyle with Claude" feature. POST /api/magic { prompt, version,
// feedback? } and get back a new version of the page (css/html/js) that has passed the hard checks
// and the reviewer. The answer streams as NDJSON: progress lines, then one "done" or "error" line.
// The Anthropic API key lives only here (env), never in a prompt or the page.
//
// Safeguards, in the order a request meets them: kill switch, method/path, Origin allow-list,
// content type and body size, input checks, per-IP and global rate limits, concurrency cap, daily
// spend cap, then the model pipeline (no tools) with hard output checks and a reviewer pass.
// Prompts are never logged.

import http from "node:http";
import { pathToFileURL } from "node:url";
import { checkVersion, cleanDevice, VERSION, LIMITS } from "../src/magic/guard.js";
import { RateLimiter, Budget, ipHasher } from "./lib/limits.mjs";
import { runPipeline, PipelineError } from "./lib/pipeline.mjs";
import { createAnthropicLlm, REVIEW_MAX_TOKENS } from "./lib/llm.mjs";
import { createMockLlm } from "./lib/mock.mjs";

const num = (v, d) => (v === undefined || v === "" || Number.isNaN(Number(v)) ? d : Number(v));

export function settingsFromEnv(env = process.env) {
    const s = {
        port: num(env.PORT, 8080),
        enabled: env.MAGIC_ENABLED !== "0" && env.MAGIC_ENABLED !== "false",
        mock: env.MAGIC_MOCK === "1",
        apiKey: env.ANTHROPIC_API_KEY ?? "",
        model: env.MAGIC_MODEL || "claude-haiku-5-5",
        // the author model for the second attempt (a retry after a rejection); same as model unless set
        retryModel: env.MAGIC_RETRY_MODEL || env.MAGIC_MODEL || "claude-haiku-5-5",
        review: env.MAGIC_REVIEW !== "0",
        maxOutputTokens: num(env.MAGIC_MAX_OUTPUT_TOKENS, 12000),
        allowedOrigins: (env.ALLOWED_ORIGINS || "https://mlrjs.de")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        trustProxy: env.TRUST_PROXY || "none", // none | cloudflare | xff
        maxPrompt: num(env.MAX_PROMPT_CHARS, LIMITS.prompt),
        maxConcurrent: num(env.MAX_CONCURRENT, 4),
        rate: {
            ipMinute: num(env.RATE_IP_PER_MIN, 4),
            ipDay: num(env.RATE_IP_PER_DAY, 50),
            // the browser's automatic "put the CV back" round (a request with feedback) has its own bucket
            fixMinute: num(env.RATE_IP_FIX_PER_MIN, num(env.RATE_IP_PER_MIN, 4)),
            fixDay: num(env.RATE_IP_FIX_PER_DAY, num(env.RATE_IP_PER_DAY, 50)),
            globalMinute: num(env.RATE_GLOBAL_PER_MIN, 30),
            globalDay: num(env.RATE_GLOBAL_PER_DAY, 600),
        },
        dailyBudgetUsd: num(env.DAILY_BUDGET_USD, 1),
        // USD per million tokens: from the table below for known models, PRICE_* / RETRY_PRICE_* override.
        price: priceFor(env.MAGIC_MODEL || "claude-haiku-5-5", env, "PRICE_", PRICES["claude-haiku-5-5"]),
        retryPrice: null,
    };
    s.retryPrice = env.MAGIC_RETRY_MODEL && env.MAGIC_RETRY_MODEL !== s.model ? priceFor(s.retryModel, env, "RETRY_PRICE_", null) : s.price;
    return s;
}

// List prices in USD per million tokens (prompts <= 100K tokens for Haiku). Cache writes are
// charged at 1.25x input (see Budget).
export const PRICES = {
    "claude-haiku-5-5": { input: 0.1, cached: 0.01, output: 0.5 },
    "claude-sonnet-5-5": { input: 2, cached: 0.1, output: 10 },
    "claude-opus-5-5": { input: 4, cached: 0.2, output: 20 },
};

function priceFor(model, env, prefix, fallback) {
    const known = PRICES[model] ?? fallback;
    const price = {
        input: num(env[`${prefix}INPUT_PER_MTOK`], known?.input ?? NaN),
        cached: num(env[`${prefix}CACHED_PER_MTOK`], known?.cached ?? NaN),
        output: num(env[`${prefix}OUTPUT_PER_MTOK`], known?.output ?? NaN),
    };
    // An unknown model without prices would make the spend cap meaningless: refuse to start.
    if (![price.input, price.cached, price.output].every(Number.isFinite))
        throw new Error(`no prices for ${model}: set ${prefix}INPUT_PER_MTOK, ${prefix}CACHED_PER_MTOK and ${prefix}OUTPUT_PER_MTOK`);
    return price;
}

const MAX_BODY = 64 * 1024;

// Why the pipeline rejected an attempt (the reviewer's issue or a sandbox rule), for the operator's
// log. The visitor's input is never logged (Datenschutzerklärung): the wish itself and anything in
// quotes is blanked, since a reviewer may quote the wish.
export function reason(text, prompt = "") {
    let r = String(text ?? "")
        .replace(/\s+/g, " ")
        .slice(0, 300);
    const p = String(prompt).trim();
    if (p) r = r.split(p).join("[wish]");
    r = r.replace(/"[^"]*"|“[^”]*”|'[^']{3,}'/g, "[…]");
    return JSON.stringify(r);
}

export function createProxy(settings, { llm, now = Date.now, log = (m) => console.log(m) } = {}) {
    const s = settings;
    if (!llm) {
        if (s.mock) llm = createMockLlm();
        else if (s.apiKey) llm = createAnthropicLlm({ apiKey: s.apiKey, model: s.model, retryModel: s.retryModel, maxTokens: s.maxOutputTokens });
    }
    const perIp = new RateLimiter({ perMinute: s.rate.ipMinute, perDay: s.rate.ipDay, now });
    // Fix rounds don't eat into the visitor's wishes. A client that sends feedback with every request
    // gets at most this second bucket on top; the global limits and the spend cap count everything.
    const perIpFix = new RateLimiter({ perMinute: s.rate.fixMinute, perDay: s.rate.fixDay, now });
    const global = new RateLimiter({ perMinute: s.rate.globalMinute, perDay: s.rate.globalDay, now });
    const budget = new Budget({ dailyUsd: s.dailyBudgetUsd, pricePerMTok: s.price, prices: { [s.retryModel]: s.retryPrice, [s.model]: s.price }, now });
    const hash = ipHasher(now);
    // Worst case for one request: two author calls, each reviewed up to twice (a cut-off review is asked again).
    // Prompts counted as cache writes (the dearer case); the retry author call at the retry model's price.
    const worstCase =
        budget.cost({ model: s.model, written: 22000 + 4 * 18000, output: s.maxOutputTokens + 4 * REVIEW_MAX_TOKENS }) +
        budget.cost({ model: s.retryModel, written: 22000, output: s.maxOutputTokens });
    let inFlight = 0;
    const stats = { ok: 0, failed: 0 };

    function clientIp(req) {
        if (s.trustProxy === "cloudflare" && req.headers["cf-connecting-ip"]) return String(req.headers["cf-connecting-ip"]);
        if (s.trustProxy === "xff" && req.headers["x-forwarded-for"]) return String(req.headers["x-forwarded-for"]).split(",")[0].trim();
        return req.socket.remoteAddress ?? "unknown";
    }

    function send(res, status, body, headers = {}) {
        const data = JSON.stringify(body);
        res.writeHead(status, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Length": Buffer.byteLength(data),
            ...headers,
        });
        res.end(data);
    }

    const fail = (res, status, error, message, headers) => send(res, status, { error, message }, headers);

    function readBody(req) {
        return new Promise((resolve, reject) => {
            let size = 0;
            const chunks = [];
            req.on("data", (c) => {
                size += c.length;
                if (size > MAX_BODY) {
                    // stop buffering, drain the rest, answer 413 and close the connection
                    req.removeAllListeners("data");
                    req.resume();
                    reject(new Error("too_large"));
                } else chunks.push(c);
            });
            req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
            req.on("error", reject);
        });
    }

    async function handle(req, res) {
        const url = new URL(req.url, "http://x");
        if (url.pathname === "/healthz") return send(res, 200, { ok: true });
        if (url.pathname !== "/api/magic") return fail(res, 404, "not_found", "not found");

        const origin = req.headers.origin;
        const originOk = typeof origin === "string" && s.allowedOrigins.includes(origin);
        const cors = originOk ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : { Vary: "Origin" };

        // Status for the page, checked on load and after each wish: is the magic there at all (on, a
        // model, budget for one more request, global daily limit not reached), and has this visitor
        // used up today's wishes? Two booleans, no counts, nothing about the spend.
        if (req.method === "GET") {
            const available = s.enabled && !!llm && !global.dayLimited("all") && budget.reserve(worstCase);
            if (available) budget.release(worstCase);
            const limited = available && perIp.dayLimited(hash(clientIp(req)));
            return send(res, 200, { available, limited, v: VERSION }, cors);
        }
        if (req.method === "OPTIONS") {
            if (!originOk) return fail(res, 403, "forbidden", "origin not allowed");
            return res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" }).end();
        }
        if (req.method !== "POST") return fail(res, 405, "method_not_allowed", "use POST", { Allow: "GET, POST" });

        if (!s.enabled) return fail(res, 503, "disabled", "the magic is switched off right now.", cors);
        if (!llm) return fail(res, 503, "disabled", "the magic isn't set up on this server.", cors);
        if (!originOk || req.headers["sec-fetch-site"] === "cross-site") return fail(res, 403, "forbidden", "origin not allowed");
        if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return fail(res, 415, "bad_request", "send JSON", cors);

        let body;
        try {
            body = JSON.parse(await readBody(req));
        } catch (e) {
            if (e.message === "too_large") return fail(res, 413, "bad_request", "request too large", { ...cors, Connection: "close" });
            return fail(res, 400, "bad_request", "invalid JSON", cors);
        }
        if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((k) => !["prompt", "version", "feedback", "device"].includes(k)))
            return fail(res, 400, "bad_request", "expected { prompt, version, feedback?, device? }", cors);
        const prompt = typeof body.prompt === "string" ? body.prompt.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim() : "";
        if (!prompt) return fail(res, 400, "bad_request", "prompt is empty", cors);
        if (prompt.length > s.maxPrompt) return fail(res, 400, "prompt_too_long", `keep it under ${s.maxPrompt} characters.`, cors);
        const version = body.version;
        // The current version goes back into the model's context, so it must pass the same checks.
        if (checkVersion(version).length) return fail(res, 400, "bad_version", "your saved version is invalid. reset it and try again.", cors);
        const feedback = body.feedback === undefined ? null : typeof body.feedback === "string" ? body.feedback.slice(0, LIMITS.feedback) : false;
        if (feedback === false) return fail(res, 400, "bad_request", "feedback must be a string", cors);

        // Limits. Per-IP first so one visitor can't use up the global allowance.
        const ipKey = hash(clientIp(req));
        const ipHit = (feedback ? perIpFix : perIp).hit(ipKey);
        if (!ipHit.ok)
            return fail(res, 429, "rate_limited", ipHit.scope === "day" ? "that's enough magic for today. come back tomorrow." : `slow down a little. try again in ${ipHit.retryAfter}s.`, {
                ...cors,
                "Retry-After": String(ipHit.retryAfter),
            });
        const gHit = global.hit("all");
        if (!gHit.ok) return fail(res, 429, "busy", `lots of people are casting spells right now. try again in ${gHit.retryAfter}s.`, { ...cors, "Retry-After": String(gHit.retryAfter) });
        if (inFlight >= s.maxConcurrent) return fail(res, 429, "busy", "the magic is busy. try again in a few seconds.", { ...cors, "Retry-After": "5" });
        if (!budget.reserve(worstCase)) return fail(res, 503, "budget", "the magic is used up for today. come back tomorrow.", cors);

        inFlight++;
        const started = now();
        res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Accel-Buffering": "no", ...cors });
        const line = (o) => res.write(JSON.stringify(o) + "\n");
        let lastChars = 0;
        try {
            const result = await runPipeline({
                llm,
                prompt,
                version,
                feedback,
                device: cleanDevice(body.device),
                review: s.review,
                onUsage: (u) => budget.add(u),
                onStage: (stage, info = {}) => {
                    // throttle "writing" progress to every ~400 characters
                    if (stage === "writing" && info.chars !== undefined) {
                        if (info.chars - lastChars < 400) return;
                        lastChars = info.chars;
                    } else if (stage === "writing") lastChars = 0;
                    // why an attempt failed (reviewer issue or sandbox rule), for the operator; never sent to the browser
                    if (stage === "retrying") log(`magic retry reason=${reason(info.reason, prompt)}`);
                    line({ type: "stage", stage, chars: info.chars, attempt: info.attempt });
                },
            });
            stats.ok++;
            log(
                `magic ok attempts=${result.attempts} bytes=${result.version.css.length + result.version.html.length + result.version.js.length} ms=${now() - started} spent=${budget.status().spentUsd}`,
            );
            line({ type: "done", version: result.version, note: result.note });
        } catch (e) {
            stats.failed++;
            const code = e instanceof PipelineError ? e.code : "upstream";
            log(`magic fail code=${code} ms=${now() - started}${e?.detail ? ` reason=${reason(e.detail, prompt)}` : ""}`);
            const message =
                code === "rejected" || code === "refused" || code === "review_failed"
                    ? e.message
                    : code === "upstream_timeout"
                      ? "the spell took too long. try again."
                      : "the magic is unavailable right now. try again later.";
            line({ type: "error", error: code, message });
        } finally {
            inFlight--;
            budget.release(worstCase);
            res.end();
        }
    }

    const server = http.createServer((req, res) => {
        handle(req, res).catch(() => {
            if (!res.headersSent) fail(res, 500, "internal", "something broke.");
            else res.end();
        });
    });
    server.requestTimeout = 60_000;
    server.headersTimeout = 10_000;
    return { server, budget, stats };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
    const settings = settingsFromEnv();
    const { server } = createProxy(settings);
    server.listen(settings.port, () => {
        const mode = settings.mock
            ? "mock model"
            : settings.apiKey
              ? settings.model + (settings.retryModel !== settings.model ? ` (retry: ${settings.retryModel})` : "")
              : "NO API KEY (requests will get 503)";
        console.log(`magic proxy on :${settings.port} · ${mode} · origins ${settings.allowedOrigins.join(",")} · budget $${settings.dailyBudgetUsd}/day`);
    });
    for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => server.close(() => process.exit(0)));
}
