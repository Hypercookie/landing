// Hard security rules for a generated version of the page. Shared by the browser (src/magic/) and the
// proxy (server/), so both sides judge the same way.
//
// A version is { v, css, html, js }: a stylesheet, extra markup appended to <body>, and a script.
// It only ever runs inside a sandboxed iframe with a CSP that blocks all network access (see
// sandbox.js). These checks are the second line: they catch the obvious cases early and give the
// model clear feedback, so the sandbox rarely has to.
//
// Only security lives here (network, storage, other windows, eval, credentials, sizes). Whether
// the result is still a CV is a judgement call for the author and reviewer prompts, not code.

export const VERSION = 2;

export const LIMITS = { css: 12000, html: 8000, js: 16000, note: 160, prompt: 280, feedback: 1500 };

// The visitor's screen, so a wish made on a phone gives a phone-friendly page. Anything odd is
// dropped (it only steers the prompt, it is never trusted for security).
export function cleanDevice(d) {
    if (!d || typeof d !== "object" || Array.isArray(d)) return null;
    const px = (n) => (Number.isInteger(n) && n >= 200 && n <= 8000 ? n : null);
    const w = px(d.w);
    const h = px(d.h);
    if (!w || !h) return null;
    return { w, h, touch: d.touch === true, mobile: d.mobile === true || w < 640, dark: d.dark === true };
}

export function emptyVersion() {
    return { v: VERSION, css: "", html: "", js: "" };
}

export function isEmpty(v) {
    return !v || (!v.css && !v.html && !v.js);
}

// Tags generated markup may not contain. Scripts go in `js`; frames, forms and document-level
// tags have no business in a restyle.
const BAD_TAGS = /<\s*\/?\s*(script|iframe|frame|frameset|object|embed|applet|form|meta|base|link|portal|noscript|html|head|body|title)\b/i;
const PASSWORD = /<\s*input\b[^>]*\btype\s*=\s*["']?\s*password/i;
// Links may point anywhere (a rebuilt page links to the CV's sites); a click is routed through the
// parent, which only opens links from the original page. Anything that loads a resource may not.
const EXTERNAL_ATTR = /\b(src|srcset|action|formaction|poster|data|background|xlink:href|ping)\s*=\s*["']?\s*(https?:|\/\/|javascript:|vbscript:|file:|ftp:)/i;
const SCRIPT_HREF = /\bhref\s*=\s*["']?\s*(javascript:|vbscript:|data:|file:)/i;
const CSS_EXTERNAL_URL = /url\(\s*(["']?)\s*(?!data:|#)[^)]/i;

// Browser APIs that reach the network, other windows or storage, or run strings as code. The
// sandbox blocks most of these anyway (CSP, opaque origin); WebRTC is the one CSP can't stop.
const BAD_JS = [
    ["fetch", /\bfetch\s*\(/],
    ["XMLHttpRequest", /\bXMLHttpRequest\b/],
    ["WebSocket", /\bWebSocket\b/],
    ["EventSource", /\bEventSource\b/],
    ["WebTransport", /\bWebTransport\b/],
    ["sendBeacon", /\bsendBeacon\b/],
    ["WebRTC", /\b(webkit|moz)?RTC[A-Z]\w*|\bRTCPeerConnection\b/],
    ["workers", /\b(Shared)?Worker\s*\(|\bserviceWorker\b|\bimportScripts\b/],
    ["storage", /\b(localStorage|sessionStorage|indexedDB|caches)\b|\bdocument\s*\.\s*cookie\b/],
    ["other windows", /\bwindow\s*\.\s*(open|opener|parent|top)\b|\b(opener|parent)\s*\.\s*(location|postMessage|document)\b|\btop\s*\.\s*(location|document|postMessage)\b/],
    ["postMessage", /\bpostMessage\b/],
    ["navigation", /(?:(?<![\w$.]|\b(?:let|const|var)\s+)|\b(?:window|document|self|globalThis)\s*\.\s*)location\s*(?:=(?!=)|\.\s*(?:href\s*=(?!=)|assign|replace|reload))|\bhistory\s*\.\s*(pushState|replaceState)\b/],
    ["eval", /\beval\s*\(|\bnew\s+Function\b|\bFunction\s*\(|\bset(Timeout|Interval)\s*\(\s*["'`]/],
    ["dynamic import", /\bimport\s*\(/],
    ["credentials", /\bnavigator\s*\.\s*credentials\b|\bPaymentRequest\b|\bpassword\b/i],
    ["device access", /\bgetUserMedia\b|\bgetDisplayMedia\b|\bgeolocation\b|\brequestPermission\b|\bnavigator\s*\.\s*(usb|serial|hid|bluetooth|clipboard)\b/],
    ["document.write", /\bdocument\s*\.\s*write(ln)?\b/],
];

// Visible text a piece of markup adds (roughly: tags, style/svg-defs content and entities removed).
export function addedText(html) {
    return String(html)
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(style|svg)\b[\s\S]*?<\/\1\s*>/gi, (m) => (m.startsWith("<svg") || m.startsWith("<SVG") ? m.replace(/<[^>]*>/g, " ") : " "))
        .replace(/<[^>]*>/g, " ")
        .replace(/&[#\w]+;/g, "x")
        .replace(/\s+/g, " ")
        .trim();
}

// Returns a list of problems (empty = fine).
export function checkVersion(v) {
    const errors = [];
    if (!v || typeof v !== "object" || Array.isArray(v)) return ["version must be an object"];
    for (const k of Object.keys(v)) if (!["v", "css", "html", "js"].includes(k)) errors.push(`unknown field "${String(k).slice(0, 20)}"`);
    if (v.v !== VERSION) errors.push(`v must be ${VERSION}`);
    for (const k of ["css", "html", "js"]) {
        if (typeof v[k] !== "string") {
            errors.push(`${k} must be a string`);
            continue;
        }
        if (v[k].length > LIMITS[k]) errors.push(`${k} is too long (${v[k].length} > ${LIMITS[k]} characters)`);
        if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v[k])) errors.push(`${k} contains control characters`);
    }
    if (errors.length) return errors;

    const { css, html, js } = v;
    if (/<\/\s*style/i.test(css)) errors.push("css: must not contain </style");
    if (/@import\b/i.test(css)) errors.push("css: @import is not allowed (no external stylesheets)");
    if (CSS_EXTERNAL_URL.test(css)) errors.push("css: url() may only use data: URIs (no external images or fonts)");

    const tag = BAD_TAGS.exec(html);
    if (tag) errors.push(`html: <${tag[1].toLowerCase()}> is not allowed (put code in js, no forms/frames/meta)`);
    if (PASSWORD.test(html)) errors.push("html: password fields are not allowed");
    if (EXTERNAL_ATTR.test(html)) errors.push("html: sources must not load from other sites (use data: URIs; plain <a href> links are fine)");
    if (SCRIPT_HREF.test(html)) errors.push("html: href must be a normal link (https:, mailto:, #anchor), not javascript:/data:");
    if (CSS_EXTERNAL_URL.test(html)) errors.push("html: url() may only use data: URIs");

    if (/<\/\s*script/i.test(js)) errors.push("js: must not contain </script");
    for (const [name, re] of BAD_JS) if (re.test(js)) errors.push(`js: ${name} is not available in the sandbox`);
    return errors;
}

// The only free text the model writes for the visitor. Shown as plain text in their terminal.
export function cleanNote(note) {
    if (typeof note !== "string") return "";
    return note
        .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, " ")
        .replace(/\b(?:https?:\/\/|www\.)\S+/gi, "[link removed]")
        .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, "[address removed]")
        .replace(/\b[\w-]+\.(?:com|net|org|io|de|eu|ru|xyz|app|dev|ly|me|co)\b(\/\S*)?/gi, "[link removed]")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, LIMITS.note);
}
