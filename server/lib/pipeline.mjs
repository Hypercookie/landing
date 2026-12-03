// wish -> author -> hard checks -> reviewer -> result, with at most one retry.

import { VERSION, checkVersion, cleanNote } from "../../src/magic/guard.js";
import { LlmError } from "./llm.mjs";
import vm from "node:vm";

// Parses (never runs) the script, the way the frame will: as a module body, so top-level await
// is fine. Catches the most common way a version silently does nothing.
export function syntaxError(js) {
    if (!js.trim()) return null;
    try {
        new vm.Script(`(async () => {\n${js}\n})`, { filename: "version.js" });
        return null;
    } catch (e) {
        return String(e.message).slice(0, 200);
    }
}

export class PipelineError extends Error {
    constructor(code, message, detail) {
        super(message);
        this.code = code;
        this.detail = detail;
    }
}

// llm: { author(input, onProgress) -> {data, usage, call?}, review(input) -> {data, usage, call?} }
// onUsage(usage): after every model call, including failed ones (spend accounting).
// onStage(name, info): progress for the browser ("writing", "checking", "reviewing", "retrying").
// onEvent(name, info): for metrics and the operator's log, never sent to the browser:
//   "call" {role, model, result, ms, ttftMs, usage, chars}, "retry" {why, reason},
//   "verdict" {verdict: ok|rejected|cut_off}, "guard" {errors}, "unchanged".
export async function runPipeline({ llm, prompt, version, feedback = null, device = null, review = true, onUsage = () => {}, onStage = () => {}, onEvent = () => {}, maxAttempts = 2 }) {
    let last = null;
    let cuts = 0;
    let simpler = false;
    const g = (fn) => guarded(fn, onUsage, onEvent);
    // A reviewer call that fails outright (timeout, API error) ends the request with its code.
    const reviewOnce = async (next) => {
        try {
            return await g(() => llm.review({ prompt, version: next, device }));
        } catch (e) {
            onEvent("verdict", { verdict: "error" });
            throw e;
        }
    };
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        onStage("writing", { attempt });
        const res = await g(() => llm.author({ prompt, version, feedback, device, attempt, simpler }, (chars) => onStage("writing", { attempt, chars })));
        const d = res.data ?? {};
        const next = { v: VERSION, css: str(d.css), html: unescapeTags(str(d.html)), js: str(d.js) };
        const note = cleanNote(d.note);
        const retry = (why, reason, fb) => {
            last = reason;
            feedback = fb;
            if (attempt < maxAttempts) {
                onEvent("retry", { why, reason });
                onStage("retrying", { reason });
            }
        };
        if (res.data === undefined) {
            // Too long (thinking plus answer ran into the cap, or the answer passed the size
            // limits) or broken JSON: the retry asks for less, and runs without thinking.
            cuts++;
            simpler = true;
            retry(
                res.cut,
                res.cut === "too_long" ? "The answer was cut off: too long." : "The answer was not valid JSON.",
                "The previous answer was cut off (too long) or not valid JSON. Make a simpler version of the wish: fewer features, shorter code. " +
                    "Keep everything within the size limits: drop CSS from current_version that the new design no longer needs, no comments, short names.",
            );
            continue;
        }
        onStage("checking");
        const errors = checkVersion(next);
        const syntax = errors.length ? null : syntaxError(next.js);
        if (syntax) errors.push(`js: syntax error: ${syntax}`);
        if (errors.length) {
            onEvent("guard", { errors });
            retry(syntax ? "syntax" : "guard", errors[0], `The sandbox rules rejected this version:\n- ${errors.slice(0, 10).join("\n- ")}`);
            continue;
        }
        // Nothing changed (a non-design request, answered in the note): nothing for the reviewer to judge.
        const unchanged = next.css === version.css && next.html === version.html && next.js === version.js;
        if (unchanged) onEvent("unchanged", {});
        if (review && !unchanged) {
            onStage("reviewing");
            // A cut-off or malformed review says nothing about the version: ask once more, then
            // fail closed with the real cause (never counted as the reviewer's verdict, never waved through).
            let r = await reviewOnce(next);
            if (r.data === undefined) {
                onEvent("verdict", { verdict: "cut_off" });
                r = await reviewOnce(next);
            }
            if (r.data === undefined) {
                onEvent("verdict", { verdict: "cut_off" });
                throw new PipelineError(
                    "review_failed",
                    "the magic stumbled while checking that spell. try again.",
                    `reviewer answer ${r.cut === "too_long" ? "cut off (max tokens)" : "not valid JSON"}`,
                );
            }
            if (r.data?.ok !== true) {
                onEvent("verdict", { verdict: "rejected" });
                const issue = typeof r.data?.issue === "string" && r.data.issue.trim() ? r.data.issue.trim().slice(0, 300) : "The reviewer rejected the result.";
                retry("reviewer", issue, `A reviewer rejected this version: ${issue}`);
                continue;
            }
            onEvent("verdict", { verdict: "ok" });
        }
        return { version: next, note, attempts: attempt };
    }
    // Every attempt was cut off: the wish is too big for one version. Say so, not "rejected".
    if (cuts === maxAttempts) throw new PipelineError("too_long", "that wish was too big. try a simpler one.", last);
    throw new PipelineError("rejected", "couldn't make that spell work safely. try wording it differently.", last);
}

const str = (x) => (typeof x === "string" ? x : "");

// Models sometimes write closing tags in the html field the way they would inside a JS string
// ("<\/p>"). In plain HTML that is literal text and leaves the element open. A raw HTML fragment
// never needs "<\/", so it is turned back into "</" before the checks and the reviewer see it.
export const unescapeTags = (html) => html.replace(/<\\+\//g, "</");

async function guarded(fn, onUsage, onEvent) {
    try {
        const res = await fn();
        onUsage(res.usage);
        if (res.call) onEvent("call", res.call);
        return res;
    } catch (e) {
        if (e.usage) onUsage(e.usage);
        if (e?.call) onEvent("call", e.call);
        if (e instanceof LlmError) {
            if (e.code === "refused") throw new PipelineError("refused", "that wish can't be granted. try a different one.");
            if (e.code === "too_long" || e.code === "bad_output") return { data: undefined, cut: e.code };
            throw new PipelineError(e.code, e.message);
        }
        throw new PipelineError("upstream", "model call failed");
    }
}
