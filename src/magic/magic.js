// "Make a wish": a visitor describes a change, the proxy (/api/magic) answers with a new
// version of the page (css/html/js), and this file shows it to this visitor only, in a sandboxed
// iframe (sandbox.js). Loaded on demand, so the default page doesn't pay for it.
//
// Versions live in a stack in this tab's sessionStorage (undo/redo/reset). Every version is
// checked again here before it runs, whatever the server said. The bar at the top lives in this
// page, not in the frame, so no generated code can hide it, fake it or press its buttons.

import { checkVersion, emptyVersion, isEmpty, cleanNote, LIMITS } from "./guard.js";
import { loadAssets, buildSrcdoc, createFrame } from "./sandbox.js";

const API = "/api/magic";
const KEY = "magic.v2";
const BOOT = "magic.boot";
const MAX_STACK = 30;
const TIMEOUT_MS = 160000;
const ALIVE_MS = 6000;

export const SUGGESTIONS = ["make it brutalist", "90s newspaper", "a snake game that reveals my CV", "dark and neon green", "make it snow"];

let stack = [emptyVersion()];
let index = 0;
let busy = false;
let bar = null;
let frame = null;
let assets = null;
let aliveTimer = null;
let nudge = null; // { prompt, base } after a fresh answer: one automatic "put the CV back" retry
let errorShown = false;
let availability = "off"; // "on" | "limited" | "off", from GET /api/magic (fails closed)
let frameKey = ""; // required on every message from the frame (see sandbox.js)
let lastAction = 0; // last link or wish-window request from the frame that was honoured

const store = {
    get(k) {
        try {
            return sessionStorage.getItem(k);
        } catch {
            return null;
        }
    },
    set(k, v) {
        try {
            if (v === null) sessionStorage.removeItem(k);
            else sessionStorage.setItem(k, v);
            return true;
        } catch {
            return false;
        }
    },
};

const current = () => stack[index];
const steps = () => stack.slice(1, index + 1).filter((v) => !isEmpty(v)).length;

function load() {
    try {
        const saved = JSON.parse(store.get(KEY) ?? "null");
        if (
            saved &&
            Array.isArray(saved.stack) &&
            saved.stack.length >= 1 &&
            saved.stack.length <= MAX_STACK &&
            Number.isInteger(saved.i) &&
            saved.i >= 0 &&
            saved.i < saved.stack.length &&
            saved.stack.every((v) => checkVersion(v).length === 0)
        ) {
            stack = saved.stack;
            index = saved.i;
            return;
        }
    } catch {}
    stack = [emptyVersion()];
    index = 0;
    store.set(KEY, null);
}

function save() {
    if (stack.length === 1 && isEmpty(current())) return store.set(KEY, null);
    // Out of quota: drop the oldest steps until it fits.
    while (!store.set(KEY, JSON.stringify({ stack, i: index })) && stack.length > 2 && index > 1) {
        stack.splice(1, 1);
        index--;
    }
}

function commit(version, { replace = false } = {}) {
    if (replace && index > 0) stack[index] = version;
    else {
        stack = stack.slice(0, index + 1);
        stack.push(version);
        if (stack.length > MAX_STACK) stack.splice(1, stack.length - MAX_STACK);
        index = stack.length - 1;
    }
    save();
    return show();
}

export function undo() {
    if (busy || index === 0) return false;
    index--;
    save();
    show();
    return true;
}

export function redo() {
    if (busy || index >= stack.length - 1) return false;
    index++;
    save();
    show();
    return true;
}

// Reset is a step too, so it can be undone.
export function reset() {
    if (busy || isEmpty(current())) return false;
    commit(emptyVersion());
    return true;
}

// ---------------------------------------------------------------------------------------------
// Showing a version: the original page, or the frame on top of it.

const pageParts = () => [...document.body.children].filter((el) => el !== bar && el !== frame && el.tagName !== "MAGIC-WISH" && el.tagName !== "SCRIPT");

function setMode(mode) {
    const html = document.documentElement;
    if (mode) html.dataset.magic = mode;
    else delete html.dataset.magic;
    const hidden = mode === "on";
    for (const el of pageParts()) {
        el.inert = hidden;
        if (hidden) el.setAttribute("aria-hidden", "true");
        else el.removeAttribute("aria-hidden");
    }
}

async function show() {
    renderBar();
    const v = current();
    clearTimeout(aliveTimer);
    errorShown = false;
    if (isEmpty(v)) {
        frame?.remove();
        frame = null;
        placeBar();
        store.set(BOOT, null);
        setMode(bar ? "bar" : null);
        return;
    }
    try {
        assets ??= await loadAssets();
    } catch {
        status("couldn't load the page for your version. try reloading.", "error");
        setMode(bar ? "bar" : null);
        return;
    }
    if (current() !== v) return; // something newer came in while loading
    if (!frame) {
        frame = createFrame();
        frame.style.cssText = "position:fixed;left:0;right:0;bottom:0;width:100%;border:0;margin:0;padding:0;z-index:2147482000;background:#ede8df;color-scheme:light dark;display:block";
        bar.after(frame);
        placeFrame();
        paintFrame();
    }
    // Watchdog: cleared when the frame says it is alive. Still set on the next load = this
    // version hung or crashed the tab, so it is skipped then.
    store.set(BOOT, String(index));
    aliveTimer = setTimeout(() => status("this spell is slow to start or broken. undo goes back a step.", "error"), ALIVE_MS);
    frameKey = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    frame.srcdoc = buildSrcdoc(assets, v, location.origin, frameKey, availability);
    setMode("on");
}

// The bar is fixed to the top of the visible viewport: when a phone browser zooms or pans (keyboard,
// pinch), it is moved along with visualViewport, so it never ends up off screen. With only the bar
// (no frame), the page gets room for it at the top.
function placeBar() {
    if (!bar) return;
    const vv = window.visualViewport;
    bar.style.transform = vv && (vv.offsetTop || vv.offsetLeft || vv.scale !== 1) ? `translate(${vv.offsetLeft}px,${vv.offsetTop}px) scale(${1 / vv.scale})` : "";
    document.body.style.paddingTop = frame ? "" : `${Math.ceil(bar.getBoundingClientRect().height / (vv?.scale || 1))}px`;
}
window.visualViewport?.addEventListener("resize", placeBar);
window.visualViewport?.addEventListener("scroll", placeBar);

function placeFrame() {
    placeBar();
    if (!frame || !bar) return;
    const h = Math.ceil(bar.getBoundingClientRect().height);
    frame.style.top = `${h}px`;
    // replaced elements don't stretch between top and bottom, so give it a height; dvh follows
    // mobile browser toolbars
    frame.style.height = `calc(100% - ${h}px)`;
    frame.style.height = `calc(100dvh - ${h}px)`;
}

function openLink(url) {
    if (typeof url !== "string" || !assets?.links.has(url)) {
        status("this version tried to open a link that isn't on the original page. blocked it.", "error");
        return;
    }
    const u = new URL(url);
    if (u.protocol === "mailto:" || u.origin === location.origin) location.href = url;
    else window.open(url, "_blank", "noopener,noreferrer");
}

addEventListener("message", (e) => {
    if (!frame || e.source !== frame.contentWindow) return;
    const d = e.data;
    if (!d || typeof d !== "object" || d.magicSandbox !== 1 || typeof d.t !== "string" || !frameKey || d.k !== frameKey) return;
    // Links and the wish window only after a real click or key press (activation inside the frame
    // counts for this page too), and at most one per second, whatever the frame sends.
    if (d.t === "link" || d.t === "prompt") {
        if (isOpen()) return; // the frame is inert behind the wish window: nothing from it counts
        if (navigator.userActivation && !navigator.userActivation.isActive) return;
        if (Date.now() - lastAction < 1000) return;
        lastAction = Date.now();
    }
    if (d.t === "alive") {
        clearTimeout(aliveTimer);
        store.set(BOOT, null);
    } else if (d.t === "error") {
        if (!errorShown) status(`a script in this version failed: ${String(d.msg).slice(0, 120)}`, "error");
        errorShown = true;
    } else if (d.t === "link") openLink(d.url);
    else if (d.t === "prompt") open(typeof d.text === "string" ? d.text.slice(0, LIMITS.prompt) : "", frame);
    else if (d.t === "check" && Array.isArray(d.missing)) onCheck(d.missing.filter((i) => Number.isInteger(i) && i >= 0 && i < assets.expected.length));
});

function onCheck(missing) {
    const pending = nudge;
    nudge = null;
    if (!missing.length) return;
    const texts = missing.map((i) => assets.expected[i]).map((x) => (x.startsWith("href:") ? `a link to ${x.slice(5)}` : x));
    if (pending && !busy) {
        status("some parts of the CV vanished. conjuring them back…");
        send(pending.prompt, {
            base: pending.base,
            replace: true,
            feedback:
                "After your code ran, these parts of the CV were no longer anywhere in the page (not even hidden):\n- " +
                texts.slice(0, 16).join("\n- ") +
                "\nPut them back verbatim, wherever they fit your design (or simply keep the original elements hidden in the DOM). Keep the rest of the design.",
        });
    } else
        status(
            `heads up: ${texts.length} part${texts.length === 1 ? " of the CV is" : "s of the CV are"} missing in this version. undo or reset brings ${texts.length === 1 ? "it" : "them"} back.`,
            "error",
        );
}

// ---------------------------------------------------------------------------------------------
// The bar. In a shadow root with fixed brand colours, in this page (outside the frame). It only
// shows state and buttons: wishes are typed in the wish window below, never in the bar.

const BAR_CSS = `
:host{all:initial;position:fixed;top:0;left:0;right:0;z-index:2147483000;display:block;transform-origin:0 0}
*{box-sizing:border-box}
.bar{background:#ff5a1f;color:#0b0d12;font:500 12px/1.4 "JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace;padding:6px 16px;text-align:left}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;max-width:1152px;margin:0 auto}
.msg{display:flex;gap:6px;align-items:center;white-space:nowrap;margin-right:auto}
.short{display:none}
.tools{display:flex;gap:2px;align-items:center;flex-wrap:wrap}
button{all:unset;cursor:pointer;padding:4px 10px;border-radius:999px;color:#0b0d12;text-decoration:underline;text-underline-offset:3px;font:inherit;white-space:nowrap;-webkit-tap-highlight-color:transparent;touch-action:manipulation;user-select:none;-webkit-user-select:none}
button:hover{background:rgba(11,13,18,.12)}
button:focus-visible{outline:2px solid #0b0d12;outline-offset:2px}
button[disabled]{opacity:.45;cursor:default;background:none}
button[hidden]{display:none}
button.solid{background:#0b0d12;color:#ede8df;text-decoration:none;margin-left:4px}
button.solid:hover{background:#1b1f2a}
button.solid[disabled]{background:#0b0d12}
button[aria-pressed=true]{background:#0b0d12;color:#ede8df;text-decoration:none}
.status{max-width:1152px;margin:4px auto 0;min-height:0}
.status:empty{display:none}
.status.error{font-weight:700}
@media (max-width:639px){.long{display:none}.short{display:inline}.count{display:none}button .short.icon{font-size:16px;line-height:1}.bar{padding:4px 8px}.row{gap:4px}.tools{gap:0;flex-wrap:nowrap}button{padding:8px 7px}button.solid{padding:8px 10px;margin-left:2px}}
@media (pointer:coarse){button{min-height:20px;padding:8px 10px}}
@media (pointer:coarse) and (max-width:639px){button{padding:8px 7px}}
`;

function renderBar() {
    const needed = stack.length > 1 || !isEmpty(current());
    if (!needed) {
        bar?.remove();
        bar = null;
        document.body.style.paddingTop = "";
        return;
    }
    if (!bar) {
        bar = document.createElement("magic-bar");
        bar.setAttribute("role", "region");
        bar.setAttribute("aria-label", "Your restyled version of this page");
        const root = bar.attachShadow({ mode: "open" });
        root.innerHTML =
            `<style>${BAR_CSS}</style><div class="bar"><div class="row">` +
            `<span class="msg">✦ <span class="long">Your own magical version</span><span class="short">your version</span><span class="count"></span></span>` +
            `<span class="tools"><button class="undo" type="button" aria-label="undo"><span class="long">undo</span><span class="short icon" aria-hidden="true">↶</span></button><button class="redo" type="button" aria-label="redo"><span class="long">redo</span><span class="short icon" aria-hidden="true">↷</span></button>` +
            `<button class="cmp" type="button" aria-pressed="false" title="Hold to see the original page"><span class="long">hold to compare</span><span class="short">compare</span></button>` +
            `<button class="wish solid" type="button" aria-haspopup="dialog">✦ <span class="long">make a wish</span><span class="short">wish</span></button>` +
            `<button class="reset solid" type="button" title="Reset to the original page"><span class="long">break the spell</span><span class="short">reset</span></button></span>` +
            `</div><div class="status" role="status" aria-live="polite"></div></div>`;
        const $ = (s) => root.querySelector(s);
        $(".wish").addEventListener("click", () => open());
        $(".undo").addEventListener("click", () => undo() && status("went back a step."));
        $(".redo").addEventListener("click", () => redo() && status("forward a step again."));
        $(".reset").addEventListener("click", () => reset() && status("spell broken: back to the original page. undo brings your version back."));
        const cmp = $(".cmp");
        const peek = (on) => {
            if (!frame) return;
            cmp.setAttribute("aria-pressed", String(on));
            frame.style.visibility = on ? "hidden" : "";
            setMode(on ? "bar" : "on");
        };
        cmp.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            peek(true);
        });
        for (const ev of ["pointerup", "pointerleave", "pointercancel", "blur"]) cmp.addEventListener(ev, () => peek(false));
        cmp.addEventListener("keydown", (e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), peek(true)));
        cmp.addEventListener("keyup", () => peek(false));
        cmp.addEventListener("contextmenu", (e) => e.preventDefault());
        document.body.prepend(bar);
        new ResizeObserver(placeFrame).observe(bar);
    }
    const root = bar.shadowRoot;
    const n = steps();
    root.querySelector(".count").textContent = isEmpty(current()) ? " · original look" : ` · ${n} change${n === 1 ? "" : "s"}`;
    root.querySelector(".undo").disabled = busy || index === 0;
    root.querySelector(".redo").disabled = busy || index >= stack.length - 1;
    root.querySelector(".reset").disabled = busy || isEmpty(current());
    root.querySelector(".cmp").disabled = !frame && isEmpty(current());
    // no magic: no wish button (undo, redo, compare and reset keep working)
    root.querySelector(".wish").hidden = availability === "off";
}

// ---------------------------------------------------------------------------------------------
// Availability. script.js checks it on page load and passes it in; this file checks again after
// every wish. "limited": this visitor used up today's wishes (the window says so); "off": the
// feature isn't there (switched off, out of budget, global limit, server unreachable): no wish UI.

const LIMITED_TEXT = "you've used today's wishes. come back tomorrow. undo and reset still work.";

export function setAvailability(state) {
    availability = ["on", "limited", "off"].includes(state) ? state : "off";
    if (availability === "off" && isOpen() && !busy) close();
    renderBar();
    renderWish();
    document.dispatchEvent(new CustomEvent("magic-availability", { detail: availability }));
}

export async function checkAvailability() {
    let state = "off";
    try {
        const res = await fetch(API, { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined });
        const d = res.ok ? await res.json() : null;
        if (d?.available === true) state = d.limited === true ? "limited" : "on";
    } catch {}
    setAvailability(state);
    return state;
}

// ---------------------------------------------------------------------------------------------
// The wish window: the one place a wish is typed. A native modal <dialog> (in a shadow root, like
// the bar): while it is open the rest of the page, the frame and the hero terminal are inert, so
// no keystroke can reach them. Esc closes it (or cancels a wish that is brewing), and focus goes
// back to where it came from. A centred card on wide screens, a bottom sheet on phones.

const WISH_CSS = `
:host{all:initial}
*{box-sizing:border-box}
dialog{--bg:#ede8df;--fg:#0b0d12;--soft:#4b5563;--line:rgba(11,13,18,.2);--field:#fff;color-scheme:light;
 border:0;padding:20px;margin:auto;width:min(560px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);overflow:auto;overscroll-behavior:contain;
 border-radius:24px;background:var(--bg);color:var(--fg);font:500 14px/1.45 "JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
@media (prefers-color-scheme:dark){dialog{--bg:#1b1f2a;--fg:#ede8df;--soft:#9ca3af;--line:rgba(237,232,223,.22);--field:#0b0d12;color-scheme:dark}}
dialog::backdrop{background:rgba(11,13,18,.6)}
form{display:grid;gap:12px;margin:0}
.head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:-6px -8px -4px 0}
h2{margin:0;font-size:18px;font-weight:700}
h2 b{color:#ff5a1f;font-weight:inherit}
p{margin:0;color:var(--soft);font-size:13px}
textarea{appearance:none;display:block;width:100%;min-height:60px;max-height:30vh;margin:0;border-radius:16px;background:var(--field);border:2px solid #ff5a1f;padding:12px 14px;color:var(--fg);font:inherit;font-size:16px;line-height:1.4;resize:none;outline:none;field-sizing:content}
textarea::placeholder{color:var(--soft);opacity:1}
textarea:focus-visible{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--fg)}
textarea:disabled{opacity:.6}
button{appearance:none;border:0;margin:0;background:none;color:inherit;font:inherit;cursor:pointer;border-radius:999px;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
button:focus-visible{outline:2px solid var(--fg);outline-offset:2px}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chips button{border:1px solid var(--line);padding:6px 12px;font-size:12px}
.chips button:hover{border-color:#ff5a1f}
.x{width:40px;height:40px;font-size:22px;line-height:1;color:var(--soft)}
.x:hover{color:var(--fg);background:var(--line)}
.foot{display:flex;justify-content:space-between;align-items:center;gap:12px}
.fine{font-size:11px;color:var(--soft)}
.cast{background:#ff5a1f;color:#0b0d12;padding:10px 18px;white-space:nowrap;font-weight:700}
.cast:hover{background:var(--fg);color:var(--bg)}
.cancel{border:1px solid var(--fg);padding:9px 16px;white-space:nowrap}
.cancel:hover{background:var(--line)}
.prog{display:none;align-items:center;gap:10px;background:#0b0d12;color:#ede8df;border-radius:16px;padding:12px 14px}
.status{font-size:12px}
.status:empty{display:none}
.status.error{font-weight:700;border-left:3px solid #ff5a1f;padding-left:8px}
.cancel,[data-busy] .chips,[data-busy] .cast{display:none}
[data-busy] .prog{display:flex}
[data-limited] .chips,[data-limited] .cast,[data-limited] textarea{display:none}
[data-busy] .cancel{display:inline-block}
@media (max-width:639px){
 dialog{margin:auto 0 0;width:100%;max-height:calc(100dvh - 8px);border-radius:24px 24px 0 0;padding:18px 16px calc(18px + env(safe-area-inset-bottom))}
 .foot{flex-wrap:wrap}
 .cast,.cancel{margin-left:auto}
}
@media (pointer:coarse){.chips button{padding:10px 14px}.x{width:44px;height:44px}.cast,.cancel{padding:12px 20px}}
`;

let wish = null; // { dialog, $ }
let returnTo = null;
let ctrl = null; // the running request, for cancel
let cancelled = false;

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function deepActive() {
    let a = document.activeElement;
    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return a;
}

function buildWish() {
    const host = document.createElement("magic-wish");
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML =
        `<style>${WISH_CSS}</style><dialog aria-labelledby="t" aria-describedby="d"><form novalidate>` +
        `<div class="head"><h2 id="t"><b>✦</b> Make a wish</h2><button type="button" class="x" aria-label="Close">×</button></div>` +
        `<p id="d">Describe how this page should look: a theme, a layout, animations, even a game. Only you see it, and you can undo it any time.</p>` +
        `<textarea name="p" rows="2" maxlength="${LIMITS.prompt}" enterkeyhint="send" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. turn it into a cocktail menu" aria-label="Your wish"></textarea>` +
        `<div class="chips" role="group" aria-label="Ideas">${SUGGESTIONS.map((s) => `<button type="button">${esc(s)}</button>`).join("")}</div>` +
        `<div class="prog" aria-hidden="true"><span class="ptext">brewing…</span></div>` +
        `<div class="status" role="status" aria-live="polite"></div>` +
        `<div class="foot"><span class="fine">sent to an AI service through this site's server. don't type personal data.</span>` +
        `<button type="submit" class="cast">cast ✦</button><button type="button" class="cancel">cancel</button></div>` +
        `</form></dialog>`;
    const $ = (s) => root.querySelector(s);
    const dialog = $("dialog");
    const text = $("textarea");
    $("form").addEventListener("submit", (e) => {
        e.preventDefault();
        cast();
    });
    text.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            cast();
        }
    });
    $(".x").addEventListener("click", () => close());
    $(".cancel").addEventListener("click", () => cancel());
    for (const b of root.querySelectorAll(".chips button"))
        b.addEventListener("click", () => {
            text.value = b.textContent;
            cast();
        });
    // Esc: cancels a brewing wish first, closes otherwise.
    dialog.addEventListener("cancel", (e) => {
        if (busy) {
            e.preventDefault();
            cancel();
        }
    });
    dialog.addEventListener("close", () => {
        if (frame?.dataset.stole) {
            delete frame.dataset.stole;
            setTimeout(show, 0);
        }
        if (busy) cancel(); // closed while brewing (e.g. Esc pressed twice): nothing may change behind the visitor's back
        const t = returnTo;
        returnTo = null;
        const usable = (el) => el?.isConnected && !el.closest?.("[inert]") && !el.disabled && el.getClientRects().length;
        if (usable(t)) t.focus({ preventScroll: true });
        else bar?.shadowRoot.querySelector(".wish").focus({ preventScroll: true });
    });
    // A click on the backdrop closes it (only when nothing is brewing).
    dialog.addEventListener("click", (e) => {
        if (e.target !== dialog || busy) return;
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    });
    document.body.append(host);
    // The frame is inert while the window is open, but a version could still pull focus into its
    // own window (window.focus()). The keyboard goes back to the wish window, and a frame that does
    // this is stopped until the window closes.
    const keep = () => {
        if (!dialog.open || !frame || document.activeElement !== frame) return;
        // stop it: an empty document until the window closes, then the version is rendered again
        frame.srcdoc = "<!doctype html>";
        frame.dataset.stole = "1";
        (busy ? $(".cancel") : text).focus();
    };
    addEventListener("blur", () => setTimeout(keep, 0));
    document.addEventListener("focusin", keep, true);
    return { dialog, $ };
}

function renderWish() {
    if (!wish) return;
    const { $ } = wish;
    const limited = availability === "limited" && !busy;
    $("form").toggleAttribute("data-busy", busy);
    $("form").toggleAttribute("data-limited", limited);
    $("textarea").disabled = busy || limited;
    if (limited) setStatus(LIMITED_TEXT);
}

// Opens the wish window, optionally prefilled. `from` is where focus goes back to afterwards.
export function open(text = "", from = null) {
    if (availability === "off" && !busy) {
        status("the magic isn't available right now.");
        return;
    }
    wish ??= buildWish();
    const { dialog, $ } = wish;
    if (!dialog.open) {
        returnTo = from ?? deepActive();
        if (!busy) setStatus("");
        dialog.showModal();
    }
    if (text && !busy) $("textarea").value = String(text).slice(0, LIMITS.prompt);
    renderWish();
    if (busy) $(".cancel").focus();
    else if (availability === "limited") $(".x").focus();
    else {
        const t = $("textarea");
        t.focus();
        t.setSelectionRange(t.value.length, t.value.length);
    }
}

export function close() {
    if (wish?.dialog.open) wish.dialog.close();
}

export const isOpen = () => !!wish?.dialog.open;

function cast() {
    const p = wish.$("textarea").value.trim();
    if (busy || availability !== "on") return;
    if (!p) {
        setStatus("type a wish first, or pick one of the ideas.");
        wish.$("textarea").focus();
        return;
    }
    send(p);
}

export function cancel() {
    if (!busy || !ctrl) return false;
    cancelled = true;
    ctrl.abort();
    return true;
}

function setStatus(text, kind = "") {
    const el = wish?.$(".status");
    if (!el) return;
    el.textContent = text;
    el.className = `status ${kind}`;
}

// Messages go to the wish window while it is open, to the bar otherwise.
function status(text, kind = "") {
    if (isOpen()) return setStatus(text, kind);
    if (bar) {
        const el = bar.shadowRoot.querySelector(".status");
        el.textContent = text;
        el.className = `status ${kind}`;
    }
}

function progress(text) {
    if (wish) wish.$(".ptext").textContent = text;
    if (!isOpen() && bar) {
        const el = bar.shadowRoot.querySelector(".status");
        el.textContent = text;
        el.className = "status";
    }
}

// ---------------------------------------------------------------------------------------------
// Talking to the proxy: NDJSON stream of stage lines, then "done" or "error".

const darkQuery = matchMedia("(prefers-color-scheme: dark)");
// The frame's own background before its page paints, so a theme switch never flashes the wrong colour.
const paintFrame = () => frame && (frame.style.background = darkQuery.matches ? "#0b0d12" : "#ede8df");
darkQuery.addEventListener?.("change", paintFrame);

// The visitor's screen goes with each wish, so a wish made on a phone gives a phone-friendly page.
const device = () => ({
    w: Math.round(innerWidth),
    h: Math.round(innerHeight),
    touch: matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0,
    mobile: matchMedia("(max-width: 639px)").matches,
    dark: darkQuery.matches,
});

const STAGES = {
    writing: (l) => `brewing${l.chars ? ` · ${(l.chars / 1000).toFixed(1)}k chars` : ""}${l.attempt > 1 ? " (second try)" : ""}`,
    checking: () => "checking the spell",
    reviewing: () => "polishing",
    retrying: () => "the spell fizzled, trying again",
};

async function send(prompt, { base = current(), feedback, replace = false } = {}) {
    if (busy) return status("still working on the last one…");
    if (prompt.length > LIMITS.prompt) return status(`that's a bit long. keep it under ${LIMITS.prompt} characters.`, "error");
    busy = true;
    cancelled = false;
    renderBar();
    renderWish();
    if (isOpen()) {
        setStatus("brewing your wish… esc or cancel stops it.");
        wish.$(".cancel").focus();
    }
    const frames = ["✦", "✧", "✶", "✧"];
    const started = Date.now();
    let stage = "brewing";
    let f = 0;
    // Past 30 s a wish is a big one (a full rebuild, or a retry): say so, instead of a bare counter.
    const tick = () => {
        const secs = Math.floor((Date.now() - started) / 1000);
        progress(`${frames[++f % frames.length]} ${secs >= 30 ? "this one is big, still working" : stage}… ${secs}s`);
    };
    tick();
    const timer = setInterval(tick, 250);
    ctrl = new AbortController();
    const abort = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let result = null;
    let failure = null;
    try {
        const body = { prompt, version: base, device: device() };
        if (feedback) body.feedback = feedback.slice(0, LIMITS.feedback);
        // how many wishes in a row this builds on (a count for the operator's metrics, nothing else)
        if (Number.isInteger(index) && index >= 0) body.depth = Math.min(index, 99);
        const res = await fetch(API, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: ctrl.signal,
            credentials: "omit",
        });
        if (!res.ok || !res.body) {
            let data = null;
            try {
                data = await res.json();
            } catch {}
            failure = typeof data?.message === "string" ? data.message.slice(0, 200) : res.status === 404 ? "the magic isn't set up on this server yet." : `the spell failed (${res.status}).`;
        } else {
            const reader = res.body.getReader();
            const dec = new TextDecoder();
            let buf = "";
            for (;;) {
                const { done, value } = await reader.read();
                if (value) buf += dec.decode(value, { stream: true });
                let nl;
                while ((nl = buf.indexOf("\n")) >= 0) {
                    const raw = buf.slice(0, nl);
                    buf = buf.slice(nl + 1);
                    let l;
                    try {
                        l = JSON.parse(raw);
                    } catch {
                        continue;
                    }
                    if (l?.type === "stage" && STAGES[l.stage]) stage = STAGES[l.stage](l);
                    else if (l?.type === "done") result = l;
                    else if (l?.type === "error") failure = typeof l.message === "string" ? l.message.slice(0, 200) : "the spell failed.";
                }
                if (done) break;
            }
            if (!result && !failure) failure = "the answer got cut off. try again.";
        }
    } catch (e) {
        failure = e.name === "AbortError" ? (cancelled ? null : "the spell took too long. try again.") : "can't reach the magic. are you offline?";
    } finally {
        clearInterval(timer);
        clearTimeout(abort);
        ctrl = null;
        busy = false;
        renderBar();
        renderWish();
        checkAvailability(); // a wish may have used up the visitor's day or the budget
        if (isOpen()) wish.$("textarea").focus();
    }
    if (cancelled) {
        cancelled = false;
        if (!bar && !isOpen()) return;
        return status("cancelled. nothing changed.");
    }
    if (failure) return status(failure, "error");
    const next = result.version;
    if (checkVersion(next).length) return status("that spell came back broken. nothing changed.", "error");
    const note = cleanNote(result.note);
    const same = next.css === base.css && next.html === base.html && next.js === base.js;
    if (same && !replace) return status(note || "nothing changed.");
    nudge = feedback ? null : { prompt, base };
    if (isOpen()) {
        wish.$("textarea").value = "";
        setStatus(""); // or "brewing your wish…" would still be there when the window opens again
        close();
    }
    await commit(next, { replace });
    status(note ? `✦ ${note}` : "✦ here's your version.");
}

// ---------------------------------------------------------------------------------------------
// On page load with a saved version (index.html sets data-magic="pending").

export function restore() {
    load();
    if (new URLSearchParams(location.search).has("original")) {
        setMode(null);
        return;
    }
    const boot = store.get(BOOT);
    if (boot !== null && !isEmpty(current())) {
        // The last render never reported back: it froze or crashed the tab. Show the original
        // page; redo brings the version back if the visitor wants to try again.
        store.set(BOOT, null);
        index = 0;
        save();
        show();
        status("your last spell froze or broke the page, so this is the original again. redo brings it back.", "error");
        return;
    }
    show();
}

export const _test = {
    get stack() {
        return stack;
    },
    get index() {
        return index;
    },
};

load();
