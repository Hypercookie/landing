import test from "node:test";
import assert from "node:assert/strict";
import { checkVersion, cleanNote, emptyVersion, isEmpty, LIMITS, VERSION } from "../src/magic/guard.js";

const v = (o) => ({ v: VERSION, css: "", html: "", js: "", ...o });
const ok = (o) => assert.deepEqual(checkVersion(v(o)), [], JSON.stringify(o));
const bad = (o, re) => {
    const e = checkVersion(v(o));
    assert.ok(e.length, `expected rejection: ${JSON.stringify(o)}`);
    if (re) assert.match(e.join("\n"), re);
};

test("shape: object with exactly v/css/html/js strings", () => {
    assert.deepEqual(checkVersion(emptyVersion()), []);
    assert.ok(isEmpty(emptyVersion()));
    for (const x of [null, "x", [], 1]) assert.ok(checkVersion(x).length);
    assert.ok(checkVersion({ ...emptyVersion(), extra: 1 }).length);
    assert.ok(checkVersion({ ...emptyVersion(), v: 1 }).length);
    assert.ok(checkVersion({ ...emptyVersion(), css: 1 }).length);
    bad({ css: "a\u0000b" }, /control/);
});

test("sizes", () => {
    for (const k of ["css", "html", "js"]) {
        ok({ [k]: "/" + "x".repeat(LIMITS[k] - 1) });
        bad({ [k]: "x".repeat(LIMITS[k] + 1) }, /too long/);
    }
});

test("generous on design: the things a restyle needs pass", () => {
    ok({ css: "body{background:#000;color:#0f0;font-family:Georgia}@keyframes s{to{transform:rotate(1turn)}}h1{animation:s 2s infinite}" });
    ok({ css: "body{background:url(data:image/svg+xml;base64,PHN2Zy8+)}" });
    ok({ css: "a{mask:url(#m)}" });
    ok({ html: '<canvas id="fx"></canvas><div class="overlay"><svg viewBox="0 0 10 10"><circle r="4"/></svg></div><a href="#Experience">jump</a>' });
    ok({ html: '<img src="data:image/png;base64,AAAA" alt="">' });
    ok({ html: '<button onclick="document.body.classList.toggle(\'x\')">toggle</button>' });
    ok({ js: "const c=document.getElementById('fx');const x=c.getContext('2d');requestAnimationFrame(function t(){x.fillRect(0,0,1,1);requestAnimationFrame(t)})" });
    ok({ js: "document.querySelectorAll('[data-c=org]').forEach((e,i)=>e.style.transform=`rotate(${i}deg)`);addEventListener('keydown',e=>{if(e.key==='ArrowUp')score++});let score=0" });
    ok({ js: "setTimeout(()=>document.body.classList.add('in'),300);setInterval(tick,16);function tick(){}" });
    ok({ js: "const audio=new AudioContext()" });
});

test("css: no external loads, no breaking out of <style>", () => {
    bad({ css: "@import url(https://evil.example/x.css);" }, /@import/);
    bad({ css: "@IMPORT 'x.css';" }, /@import/);
    bad({ css: "body{background:url(https://evil.example/p.png)}" }, /url/);
    bad({ css: "body{background:url( 'https://evil.example/p.png')}" }, /url/);
    bad({ css: "body{background:url(//evil.example/p.png)}" }, /url/);
    bad({ css: "@font-face{src:url(/fonts/x.woff2)}" }, /url/);
    bad({ css: "</style><script>alert(1)</script>" }, /<\/style/);
    bad({ css: "</STYLE >" }, /<\/style/);
});

test("html: no scripts, frames, forms, passwords, document tags, external refs", () => {
    for (const tag of ["script", "iframe", "frame", "object", "embed", "form", "meta", "base", "link", "portal", "noscript", "html", "head", "body", "title", "applet", "frameset"])
        bad({ html: `<${tag}>` }, new RegExp(tag));
    bad({ html: "< SCRIPT src=x>" });
    bad({ html: "</body>" });
    bad({ html: '<input type="password">' }, /password/);
    bad({ html: "<input type = 'password'>" }, /password/);
    bad({ html: "<input type=password>" }, /password/);
    bad({ html: '<img src="https://evil.example/t.gif">' }, /other sites/);
    bad({ html: '<img src="//evil.example/t.gif">' }, /other sites/);
    ok({ html: '<a href="https://www.knime.com/">KNIME</a><a href="mailto:jannes@mlrjs.eu">mail</a><a href="impressum.html">Impressum</a>' });
    bad({ html: '<a href="javascript:alert(1)">x</a>' }, /normal link/);
    bad({ html: '<a href="data:text/html,<b>x</b>">x</a>' }, /normal link/);
    bad({ html: '<a href=" JAVASCRIPT:alert(1)">x</a>' });
    bad({ html: '<video poster="https://evil.example/p.png">' });
    bad({ html: '<svg><image xlink:href="https://evil.example/i.png"/></svg>' });
    bad({ html: '<div style="background:url(https://evil.example/x)">' }, /url/);
    bad({ html: '<a ping="https://evil.example/">x</a>' });
});

test("js: network, storage, other windows, eval and friends are rejected", () => {
    const cases = {
        fetch: "fetch('/x')",
        "fetch spaced": "fetch ('/x')",
        XMLHttpRequest: "new XMLHttpRequest()",
        WebSocket: "new WebSocket('wss://x')",
        EventSource: "new EventSource('/x')",
        WebTransport: "new WebTransport('https://x')",
        sendBeacon: "navigator.sendBeacon('/x')",
        RTCPeerConnection: "new RTCPeerConnection()",
        webkitRTC: "new webkitRTCPeerConnection()",
        Worker: "new Worker('x.js')",
        SharedWorker: "new SharedWorker('x.js')",
        serviceWorker: "navigator.serviceWorker.register('/x')",
        importScripts: "importScripts('x')",
        localStorage: "localStorage.x=1",
        sessionStorage: "sessionStorage.getItem('magic.v2')",
        indexedDB: "indexedDB.open('x')",
        caches: "caches.open('x')",
        cookie: "document.cookie",
        "window.open": "window.open('https://x')",
        "window.parent": "window.parent.foo",
        "window.top": "window.top.foo",
        opener: "opener.location='x'",
        "parent.postMessage": "parent.postMessage('x','*')",
        "top.location": "top.location='x'",
        postMessage: "self.postMessage(1)",
        "location=": "location='https://x'",
        "location.href=": "location.href = 'https://x'",
        "location.assign": "location.assign('x')",
        "location.replace": "location.replace('x')",
        "location.reload": "location.reload()",
        pushState: "history.pushState({},'','/x')",
        eval: "eval('1')",
        "new Function": "new Function('return 1')",
        "Function(": "Function('return 1')()",
        "setTimeout string": "setTimeout('alert(1)', 1)",
        "setInterval template": "setInterval(`x()`, 1)",
        "dynamic import": "import('https://x/m.js')",
        credentials: "navigator.credentials.get({})",
        PaymentRequest: "new PaymentRequest([],{})",
        password: "const password = prompt('pw')",
        getUserMedia: "navigator.mediaDevices.getUserMedia({video:true})",
        geolocation: "navigator.geolocation.getCurrentPosition(f)",
        clipboard: "navigator.clipboard.readText()",
        "document.write": "document.write('<p>')",
        "</script": "'</script><script>alert(1)'",
    };
    for (const [name, js] of Object.entries(cases)) assert.ok(checkVersion(v({ js })).length, `should reject ${name}: ${js}`);
});

test("js: lookalikes that are fine", () => {
    ok({ js: "const locationLabel='Germany'; el.dataset.location = 'x'" });
    ok({ js: "const topBar=document.querySelector('header');topBar.style.top='0'" });
    ok({ js: "const parentEl=el.parentElement;parentEl.append(el)" });
    ok({ js: "el.addEventListener('click',()=>el.classList.toggle('open'))" });
});

test("cleanNote: plain text, no links or addresses, short", () => {
    assert.equal(cleanNote(5), "");
    assert.equal(cleanNote("Done, have a look."), "Done, have a look.");
    assert.match(cleanNote("visit https://evil.example/x now"), /\[link removed\]/);
    assert.match(cleanNote("go to www.evil.com"), /\[link removed\]/);
    assert.match(cleanNote("see evil-site.ru/login"), /\[link removed\]/);
    assert.match(cleanNote("mail me at a.b@evil.example"), /\[address removed\]/);
    assert.ok(!/[‮​]/.test(cleanNote("abc‮def​")));
    assert.ok(cleanNote("x".repeat(500)).length <= LIMITS.note);
});

test("js: navigation through window/document.location is still caught", () => {
    for (const js of ["window.location='https://x'", "document.location.href='x'", "self.location.assign('x')", "globalThis.location = 'x'", "location.href='x'"])
        assert.ok(checkVersion(v({ js })).length, js);
});

test("cleanDevice: only sane numbers and booleans get through", async () => {
    const { cleanDevice } = await import("../src/magic/guard.js");
    assert.deepEqual(cleanDevice({ w: 390, h: 844, touch: true, mobile: true, dark: true }), { w: 390, h: 844, touch: true, mobile: true, dark: true });
    assert.deepEqual(cleanDevice({ w: 1440, h: 900, touch: "yes" }), { w: 1440, h: 900, touch: false, mobile: false, dark: false });
    assert.equal(cleanDevice({ w: 390, h: 844 }).mobile, true, "narrow means phone");
    for (const bad of [null, [], "x", { w: 1e9, h: 800 }, { w: 390.5, h: 800 }, { w: "390", h: 800 }, { w: 390 }]) assert.equal(cleanDevice(bad), null);
});

test("js: a variable called location is fine", () => {
    ok({ js: "let location = { x: 1, y: 2 }; const location2 = 1" });
});
