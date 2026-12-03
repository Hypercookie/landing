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

// llm: { author(input, onProgress) -> {data, usage}, review(input) -> {data, usage} }
// onUsage(usage): after every model call, including failed ones (spend accounting).
// onStage(name, info): progress for the browser ("writing", "checking", "reviewing", "retrying").
export async function runPipeline({ llm, prompt, version, feedback = null, device = null, review = true, onUsage = () => {}, onStage = () => {}, maxAttempts = 2 }) {
    let last = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (attempt > 1) onStage("retrying", { reason: last });
        onStage("writing", { attempt });
        const res = await guarded(() => llm.author({ prompt, version, feedback, device, attempt }, (chars) => onStage("writing", { attempt, chars })), onUsage);
        const d = res.data ?? {};
        const next = { v: VERSION, css: str(d.css), html: unescapeTags(str(d.html)), js: str(d.js) };
        const note = cleanNote(d.note);
        if (res.data === undefined) {
            last = "The answer was cut off (too long) or not valid JSON. Write much more compact code: drop CSS from current_version that the new design no longer needs, no comments, short names.";
            feedback = last;
            continue;
        }
        onStage("checking");
        const errors = checkVersion(next);
        const syntax = errors.length ? null : syntaxError(next.js);
        if (syntax) errors.push(`js: syntax error: ${syntax}`);
        if (errors.length) {
            last = errors[0];
            feedback = `The sandbox rules rejected this version:\n- ${errors.slice(0, 10).join("\n- ")}`;
            continue;
        }
        if (review) {
            onStage("reviewing");
            // A cut-off or malformed review says nothing about the version: ask once more, then
            // fail closed with the real cause (never counted as the reviewer's verdict, never waved through).
            let r = await guarded(() => llm.review({ prompt, version: next, device }), onUsage);
            if (r.data === undefined) r = await guarded(() => llm.review({ prompt, version: next, device }), onUsage);
            if (r.data === undefined)
                throw new PipelineError(
                    "review_failed",
                    "the magic stumbled while checking that spell. try again.",
                    `reviewer answer ${r.cut === "too_long" ? "cut off (max tokens)" : "not valid JSON"}`,
                );
            if (r.data?.ok !== true) {
                last = typeof r.data?.issue === "string" && r.data.issue.trim() ? r.data.issue.trim().slice(0, 300) : "The reviewer rejected the result.";
                feedback = `A reviewer rejected this version: ${last}`;
                continue;
            }
        }
        return { version: next, note, attempts: attempt };
    }
    throw new PipelineError("rejected", "couldn't make that spell work safely. try wording it differently.", last);
}

const str = (x) => (typeof x === "string" ? x : "");

// Models sometimes write closing tags in the html field the way they would inside a JS string
// ("<\/p>"). In plain HTML that is literal text and leaves the element open. A raw HTML fragment
// never needs "<\/", so it is turned back into "</" before the checks and the reviewer see it.
export const unescapeTags = (html) => html.replace(/<\\+\//g, "</");

async function guarded(fn, onUsage) {
    try {
        const res = await fn();
        onUsage(res.usage);
        return res;
    } catch (e) {
        if (e.usage) onUsage(e.usage);
        if (e instanceof LlmError) {
            if (e.code === "refused") throw new PipelineError("refused", "that wish can't be granted. try a different one.");
            if (e.code === "too_long" || e.code === "bad_output") return { data: undefined, cut: e.code };
            throw new PipelineError(e.code, e.message);
        }
        throw new PipelineError("upstream", "model call failed");
    }
}
