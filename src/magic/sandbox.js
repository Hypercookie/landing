// Renders a visitor's version of the page inside a sandboxed iframe. This is the hard security
// boundary for generated code (guard.js is only the early warning):
//
// - sandbox="allow-scripts" and nothing else: the frame gets an opaque origin, so it can't read
//   this site's cookies or storage, can't open popups, submit forms or navigate the top page.
// - a CSP inside the frame with no network at all (connect-src/img-src/font-src: none or data:),
//   no eval, no workers, no nested frames, no form targets.
// - the parent page's own CSP (frame-src 'self') stops the frame from navigating itself to
//   another site.
// - powerful features (camera, mic, geolocation, payment, ...) are switched off with allow="".
// - the bootstrap below removes the WebRTC constructors (the one network path CSP doesn't cover)
//   and turns link clicks into messages, so the parent decides what opens.
//
// Messages from the frame are untrusted: the parent checks event.source, the shape of each
// message, and only opens links that are on the original page.

const PAGE = "index.html";
const CSS = "output.css";
const SCRIPT = "script.js";

let assets = null;

const CSP = [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "media-src data: blob:",
    "connect-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
].join("; ");

// Features a generated page never needs. Listed explicitly: an empty allow attribute would still
// let same-origin-by-default features through in some browsers.
const DENY = [
    "accelerometer",
    "autoplay",
    "camera",
    "clipboard-read",
    "clipboard-write",
    "display-capture",
    "encrypted-media",
    "fullscreen",
    "geolocation",
    "gyroscope",
    "hid",
    "idle-detection",
    "magnetometer",
    "microphone",
    "midi",
    "payment",
    "publickey-credentials-get",
    "screen-wake-lock",
    "serial",
    "usb",
    "xr-spatial-tracking",
]
    .map((f) => `${f} 'none'`)
    .join("; ");

const norm = (s) => String(s).replace(/\s+/g, " ").trim();

async function dataUri(url, type) {
    const res = await fetch(url, { cache: "force-cache" });
    if (!res.ok) throw new Error(`asset ${url}: ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return `data:${type};base64,${btoa(bin)}`;
}

async function text(url) {
    const res = await fetch(url, { cache: "force-cache" });
    if (!res.ok) throw new Error(`asset ${url}: ${res.status}`);
    return res.text();
}

// Does a unicode-range ("U+0-FF, U+2??, U+131") include "A"?
const latin = (range) =>
    range.split(",").some((part) => {
        const [a, b = a] = part.trim().replace(/^U\+/i, "").split("-");
        return parseInt(a.replace(/\?/g, "0"), 16) <= 0x41 && 0x41 <= parseInt(b.replace(/\?/g, "F"), 16);
    });

// The pristine page, its CSS (fonts inlined) and script, fetched once from this same server.
export async function loadAssets(base = document.baseURI) {
    if (assets) return assets;
    const abs = (u) => new URL(u, base).href;
    // the page itself from the URL it was loaded from (a cache hit), not a second copy under another name
    const page = new URL(base);
    page.search = page.hash = "";
    const [html, cssRaw, script] = await Promise.all([text(page.pathname.endsWith("/") ? page.href : abs(PAGE)), text(abs(CSS)), text(abs(SCRIPT))]);

    // Only the Latin font files go into the frame (the ones the page already loaded); the
    // extended-Latin faces would add about 90 KB per wish. Rarer letters use a system font there.
    let css = cssRaw.replace(/@font-face\s*{[^}]*}/g, (face) => (latin(face.match(/unicode-range:([^;}]*)/)?.[1] ?? "U+0-10FFFF") ? face : ""));
    const fontUrls = [...new Set([...css.matchAll(/url\(\s*["']?(\.?\/?fonts\/[^"')]+\.woff2)["']?\s*\)/g)].map((m) => m[1]))];
    const fonts = await Promise.all(fontUrls.map((u) => dataUri(new URL(u, abs(CSS)).href, "font/woff2")));
    fontUrls.forEach((u, i) => (css = css.split(u).join(fonts[i])));

    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("script").forEach((s) => s.remove());
    // Images become data: URIs (the frame may not load anything).
    for (const img of doc.querySelectorAll("img[src]")) {
        const src = img.getAttribute("src");
        if (src.startsWith("data:")) continue;
        try {
            img.setAttribute("src", await dataUri(abs(src), src.endsWith(".svg") ? "image/svg+xml" : "image/png"));
        } catch {
            img.removeAttribute("src");
        }
    }
    const links = new Set(["mailto:jannes@mlrjs.eu"]);
    for (const a of doc.querySelectorAll("a[href]")) {
        const href = a.getAttribute("href");
        if (!href.startsWith("#")) links.add(new URL(href, base).href);
    }
    assets = {
        body: doc.body.innerHTML,
        bodyClass: doc.body.getAttribute("class") ?? "",
        htmlClass: doc.documentElement.getAttribute("class") ?? "",
        css,
        // The site script runs in the frame too (terminal, rack, filters). Its network calls fail
        // quietly there (CSP), and its links go through window.open, which the bootstrap routes.
        script,
        links,
        expected: expectedTexts(doc),
    };
    return assets;
}

// The CV's information, in small pieces: what must still be somewhere in the page after the
// generated code ran. Structure, order and look are free (a cocktail menu is fine); hidden counts
// as present. The frame compares case-, space- and dash-insensitively, and the parent asks the
// model once to put missing pieces back. Entries starting with "href:" are links that must exist.
// This is a soft check: the hard rules are the sandbox and guard.js.
export function expectedTexts(doc) {
    const pick = (sel) => [...doc.querySelectorAll(sel)].map((e) => norm(e.textContent)).filter(Boolean);
    const texts = [
        ...pick("[data-c=intro]").flatMap((t) => t.split(/(?<=\.)\s+(?=[A-Z])/)),
        ...pick("[data-c=facts] dd"),
        ...pick("[data-c=org]"),
        ...pick("[data-c=role]").flatMap((t) => t.split(/\s+·\s+/)),
        ...[...doc.querySelectorAll("[data-c=cta] a, footer nav a, [data-c=thesis] a")].map((a) => "href:" + a.getAttribute("href")),
    ];
    return [...new Set(texts)];
}

// The bootstrap runs before any generated code and keeps two things private in its closure:
// - KEY, a random value per render that the parent requires on every message. The script element
//   removes itself, so generated code can't read the key and can't forge messages with
//   parent.postMessage.
// - a gesture token: opening a link or the wish window needs a real click or key press (isTrusted,
//   seen first because these listeners are registered first) in the last 1.5 s, one action per
//   gesture. Generated code can't flood the parent with links or reopen the wish window.
const BOOTSTRAP = (parentOrigin, expected, key, status) => `(() => {
  "use strict";
  const P = window.parent, O = ${JSON.stringify(parentOrigin)}, EXPECTED = ${JSON.stringify(expected)}, KEY = ${JSON.stringify(key)};
  const send = (m) => { try { P.postMessage(Object.assign({ magicSandbox: 1, k: KEY }, m), O); } catch {} };
  let gestureAt = -1e9, spent = true;
  const gesture = (e) => { if (e.isTrusted) { gestureAt = performance.now(); spent = false; } };
  addEventListener("pointerdown", gesture, true);
  addEventListener("keydown", gesture, true);
  const allowed = () => { if (spent || performance.now() - gestureAt > 1500) return false; spent = true; return true; };
  for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "mozRTCPeerConnection", "RTCDataChannel", "RTCRtpSender", "RTCRtpReceiver", "RTCIceCandidate", "RTCSessionDescription", "WebSocket", "WebTransport", "EventSource", "Worker", "SharedWorker"]) {
    try { Object.defineProperty(window, k, { value: undefined, configurable: false, writable: false }); } catch {}
  }
  const open = (url) => { if (typeof url === "string" && url.length < 2000 && allowed()) send({ t: "link", url: new URL(url, document.baseURI).href }); return null; };
  try { Object.defineProperty(window, "open", { value: open, configurable: false, writable: false }); } catch {}
  addEventListener("click", (e) => {
    const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a) return;
    const href = a.getAttribute("href") || "";
    e.preventDefault();
    if (href.startsWith("#")) {
      const el = href.length > 1 && document.getElementById(decodeURIComponent(href.slice(1)));
      (el || document.body).scrollIntoView({ behavior: "smooth" });
      return;
    }
    open(a.href);
  }, true);
  addEventListener("submit", (e) => e.preventDefault(), true);
  let errors = 0;
  const err = (msg) => { if (errors++ < 3) send({ t: "error", msg: String(msg || "error").slice(0, 200) }); };
  addEventListener("error", (e) => err(e.message || (e.error && e.error.message)), true);
  addEventListener("unhandledrejection", (e) => err(e.reason && e.reason.message || e.reason));
  const check = () => {
    let all = "";
    const w = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && n.parentElement.closest("script,style,noscript") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    while (w.nextNode()) all += w.currentNode.nodeValue;
    for (const el of document.querySelectorAll("input[value],textarea")) all += " " + (el.value || "");
    const squash = (s) => String(s).toLowerCase().replace(/[\\s\\u00a0]+/g, "").replace(/[\\u2010-\\u2015\\u2212]/g, "-");
    all = squash(all);
    const hrefs = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
    const has = (x) => (x.startsWith("href:") ? hrefs.some((h) => h === x.slice(5) || h.startsWith(x.slice(5))) : all.includes(squash(x)));
    send({ t: "check", missing: EXPECTED.map((x, i) => (has(x) ? -1 : i)).filter((i) => i >= 0) });
  };
  addEventListener("load", () => { send({ t: "alive" }); setTimeout(check, 1200); });
  Object.defineProperty(window, "__sandbox", { value: Object.freeze({
    prompt: (text) => { if (allowed()) send({ t: "prompt", text: String(text || "").slice(0, 280) }); },
    open,
    status: ${JSON.stringify(status)},
  }) });
  try { document.currentScript.remove(); } catch {}
})();`;

// Keeps generated text from closing the element it sits in.
const safeStyle = (s) => String(s).replace(/<\/(style)/gi, "<\\/$1");
const safeScript = (s) =>
    String(s)
        .replace(/<\/(script)/gi, "<\\/$1")
        .replace(/<!--/g, "<\\!--");

export function buildSrcdoc(a, version, parentOrigin = location.origin, key = "", status = "on") {
    return (
        `<!doctype html><html lang="en" class="${a.htmlClass}"><head><meta charset="utf-8">` +
        `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
        `<meta name="viewport" content="width=device-width, initial-scale=1">` +
        `<meta name="referrer" content="no-referrer">` +
        `<script>${safeScript(BOOTSTRAP(parentOrigin, a.expected, key, ["on", "limited", "off"].includes(status) ? status : "off"))}</script>` +
        `<style>${safeStyle(a.css)}</style>` +
        `<style id="magic-style">${safeStyle(version.css)}</style>` +
        `</head><body class="${a.bodyClass}">${a.body}${version.html}` +
        `<script type="module">${safeScript(a.script)}</script>` +
        (version.js ? `<script type="module">${safeScript(version.js)}</script>` : "") +
        `</body></html>`
    );
}

export function createFrame() {
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");
    f.setAttribute("allow", DENY);
    f.setAttribute("referrerpolicy", "no-referrer");
    f.setAttribute("credentialless", "");
    f.setAttribute("loading", "eager");
    f.title = "Your restyled version of this page";
    return f;
}

export { CSP };
