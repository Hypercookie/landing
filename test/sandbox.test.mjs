import test from "node:test";
import assert from "node:assert/strict";
import { buildSrcdoc, CSP } from "../src/magic/sandbox.js";

const assets = { body: "<main><h1>Hey</h1></main>", bodyClass: "bg-bone", htmlClass: "scroll-smooth", css: "body{}", script: "console.log(1)", expected: ["Hey"], links: new Set() };

test("CSP: no network, no eval, no frames, no forms", () => {
    for (const d of ["default-src 'none'", "connect-src 'none'", "frame-src 'none'", "worker-src 'none'", "form-action 'none'", "base-uri 'none'", "object-src 'none'"]) assert.ok(CSP.includes(d), d);
    assert.ok(!CSP.includes("unsafe-eval"));
    assert.ok(!/https?:|\*/.test(CSP), "no hosts allowed");
});

test("srcdoc: CSP comes first, bootstrap runs before any page or generated code", () => {
    const html = buildSrcdoc(assets, { v: 2, css: "h1{color:red}", html: "<p>x</p>", js: "document.title='x'" }, "https://mlrjs.de");
    const i = (s) => html.indexOf(s);
    assert.ok(i("Content-Security-Policy") > 0 && i("Content-Security-Policy") < i("<script>"));
    assert.ok(i("RTCPeerConnection") < i("body{}"));
    assert.ok(i("body{}") < i("h1{color:red}"));
    assert.ok(i("<p>x</p>") < i("console.log(1)"));
    assert.ok(i("console.log(1)") < i("document.title='x'"));
    assert.ok(html.includes('"https://mlrjs.de"'), "messages go only to the parent's origin");
});

test("srcdoc: generated code can't close its own element", () => {
    const html = buildSrcdoc(assets, { v: 2, css: "</style><script>alert(1)</script>", html: "", js: "'</script><img src=x onerror=alert(1)>'" }, "https://mlrjs.de");
    assert.ok(!html.includes("</style><script>alert(1)"));
    assert.ok(!html.includes("'</script><img"));
});

test("bootstrap: per-render key on every message, script removes itself, links and the wish window need a gesture", () => {
    const html = buildSrcdoc({ body: "", bodyClass: "", htmlClass: "", css: "", script: "", expected: [] }, { v: 2, css: "", html: "", js: "" }, "https://mlrjs.de", "k3y");
    assert.match(html, /KEY = "k3y"/);
    assert.match(html, /magicSandbox: 1, k: KEY/);
    assert.match(html, /document\.currentScript\.remove\(\)/);
    assert.match(html, /url\.length < 2000 && allowed\(\)/);
    assert.match(html, /prompt: \(text\) => \{ if \(allowed\(\)\)/);
});
