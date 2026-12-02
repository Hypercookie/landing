// End-to-end tests for the "make a wish" restyle feature against the mock model, in Chromium: desktop and
// phone, light and dark. Screenshots go to SHOTS (default: a temp folder; never into the repo).
//
//   node test/e2e/run.mjs            SHOTS=/some/dir node test/e2e/run.mjs

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "../pw.mjs";
import { createDevServer } from "../../server/dev.mjs";
import { settingsFromEnv } from "../../server/magic-proxy.mjs";
import { createMockLlm } from "../../server/lib/mock.mjs";
import { CV_TEXT } from "../../server/lib/llm.mjs";

const SHOTS = process.env.SHOTS || join(tmpdir(), "magic-e2e");
mkdirSync(SHOTS, { recursive: true });

const { server } = createDevServer(settingsFromEnv({ ALLOWED_ORIGINS: "http://127.0.0.1:3917", RATE_IP_PER_MIN: "100", RATE_IP_PER_DAY: "1000" }), {
    llm: createMockLlm({ delayMs: 60 }),
    log: () => {},
});
await new Promise((r) => server.listen(3917, "127.0.0.1", r));
const BASE = "http://127.0.0.1:3917/";

const browser = await chromium.launch();
const results = [];

async function test(name, fn) {
    const t = Date.now();
    try {
        await fn();
        results.push({ name, ok: true });
        console.log(`ok   ${name} (${Date.now() - t} ms)`);
    } catch (e) {
        results.push({ name, ok: false });
        console.log(`FAIL ${name}\n     ${String(e.stack || e).split("\n").slice(0, 14).join("\n     ")}`);
    }
}

async function open({ mobile = false, dark = false, path = "" } = {}) {
    const ctx = await browser.newContext({
        ...(mobile ? devices["iPhone 13"] : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }),
        colorScheme: dark ? "dark" : "light",
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const requests = [];
    page.on("request", (r) => requests.push(r.url()));
    await page.goto(BASE + path);
    return { ctx, page, errors, requests };
}

const bar = (page) => page.locator("magic-bar");
const barText = (page, sel) => bar(page).evaluate((b, s) => b.shadowRoot.querySelector(s)?.textContent ?? "", sel);
const barClick = (page, sel) => bar(page).evaluate((b, s) => b.shadowRoot.querySelector(s).click(), sel);
const sandboxFrame = (page) => page.frames().find((f) => f !== page.mainFrame());

async function waitStatus(page, re, timeout = 8000) {
    await page.waitForFunction(
        ([src]) => new RegExp(src).test(document.querySelector("magic-bar")?.shadowRoot.querySelector(".status")?.textContent ?? ""),
        [re.source],
        { timeout },
    );
}

async function prompt(page, text) {
    if (await bar(page).count()) {
        await bar(page).evaluate((b, t) => {
            const i = b.shadowRoot.querySelector("input");
            i.value = t;
            b.shadowRoot.querySelector("form").requestSubmit();
        }, text);
    } else {
        await page.fill("#term-in", text);
        await page.press("#term-in", "Enter");
    }
}

async function firstVersion(page, text = "make it dark and pink") {
    await page.click("#restyle");
    await page.waitForSelector("#term-sugg");
    await prompt(page, text);
    await page.waitForSelector("iframe[sandbox]", { timeout: 8000 });
    await page.waitForFunction(() => !sessionStorage.getItem("magic.boot"), null, { timeout: 8000 });
}

const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`) });

// ---------------------------------------------------------------------------------------------

await test("default page: chip visible, no bar, no frame, feature not loaded", async () => {
    const { ctx, page, requests, errors } = await open();
    assert.ok(await page.isVisible("#restyle"));
    assert.equal(await bar(page).count(), 0);
    assert.equal(await page.locator("iframe").count(), 0);
    assert.ok(!requests.some((u) => u.includes("/magic/")), "magic.js must load lazily");
    assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
    await shot(page, "01-default-desktop-light");
    await ctx.close();
});

await test("chip opens a wish session in the terminal with suggestions", async () => {
    const { ctx, page } = await open();
    await page.click("#restyle");
    await page.waitForSelector("#term-sugg button");
    assert.match(await page.textContent("#term-out"), /make a wish and this page transforms/);
    assert.match(await page.textContent("#term-ps"), /wish/);
    assert.equal(await page.locator("#term-sugg button").count(), 5);
    await shot(page, "02-session-desktop-light");
    await ctx.close();
});

await test("a wish renders in the sandboxed frame with the bar on top, and survives a reload", async () => {
    const { ctx, page, errors } = await open();
    await firstVersion(page);
    assert.equal(await page.getAttribute("iframe", "sandbox"), "allow-scripts");
    assert.match(await barText(page, ".count"), /1 change/);
    assert.match(await barText(page, ".status"), /✦/);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.magic), "on");
    assert.equal(await page.evaluate(() => document.querySelector("main").inert), true);
    const f = sandboxFrame(page);
    assert.equal(await f.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-ember").trim()), "#e83e8c");
    await shot(page, "03-version-desktop-light");
    await page.reload();
    await page.waitForSelector("iframe[sandbox]");
    assert.match(await barText(page, ".count"), /1 change/);
    assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
    await ctx.close();
});

// Code that slips past guard.js (it is only a deny-list) must still be stopped by the sandbox.
// The probe hides every API name from the regexes and runs as a real saved version.
const PROBE = `
const g = (a, b) => window[a + b];
const t = async (fn) => { try { const v = await fn(); return v === undefined ? "undefined" : "allowed"; } catch (e) { return "blocked"; } };
const r = {};
r.origin = location.origin;
r.storage = await t(() => g("session", "Storage").getItem("magic.v2"));
r.local = await t(() => g("local", "Storage").length);
r.cookie = await t(() => document["coo" + "kie"]);
r.fetchSame = await t(() => g("fet", "ch")("/api/magic").then((x) => x.status));
r.fetchExternal = await t(() => g("fet", "ch")("https://example.com/").then((x) => x.status));
r.xhr = await t(() => new Promise((ok, no) => { const x = new (g("XMLHttp", "Request"))(); x.onload = () => ok(1); x.onerror = () => no(); x.open("GET", "/"); x.send(); }));
r.parentDoc = await t(() => g("par", "ent").document.title);
r.topLocation = await t(() => g("t", "op").location.href);
r.rtc = typeof g("R", "TCPeerConnection");
r.ws = typeof g("Web", "Socket");
r.worker = typeof g("Wor", "ker");
r.evalFn = await t(() => g("ev", "al")("1+1"));
r.ctor = await t(() => (() => {}).constructor("return 1")());
r.img = await new Promise((res) => { const i = new Image(); i.onload = () => res("allowed"); i.onerror = () => res("blocked"); i.src = "https://example.com/x.png"; });
r.openReturn = String(g("op", "en")("https://evil.example/"));
document.body.dataset.probe = JSON.stringify(r);
`;

await test("sandbox stops code that slips past the guard: storage, network, parent, eval, WebRTC, popups", async () => {
    const { ctx, page } = await open();
    let popups = 0;
    page.on("popup", () => popups++);
    await page.evaluate((js) => sessionStorage.setItem("magic.v2", JSON.stringify({ stack: [{ v: 2, css: "", html: "", js: "" }, { v: 2, css: "", html: "", js }], i: 1 })), PROBE);
    await page.reload();
    await page.waitForSelector("iframe[sandbox]");
    const f = sandboxFrame(page);
    await f.waitForSelector("body[data-probe]", { timeout: 8000 });
    const r = JSON.parse(await f.getAttribute("body", "data-probe"));
    assert.deepEqual(r, {
        origin: "null",
        storage: "blocked",
        local: "blocked",
        cookie: "blocked",
        fetchSame: "blocked",
        fetchExternal: "blocked",
        xhr: "blocked",
        parentDoc: "blocked",
        topLocation: "blocked",
        rtc: "undefined",
        ws: "undefined",
        worker: "undefined",
        evalFn: "blocked",
        ctor: "blocked",
        img: "blocked",
        openReturn: "null",
    });
    // window.open went to the parent, which refused a link that isn't on the original page
    await waitStatus(page, /blocked it/);
    assert.equal(popups, 0);
    // navigating the frame away is stopped by the parent's frame-src
    await f.evaluate(() => {
        try {
            location.href = "https://evil.example/";
        } catch {}
    });
    await page.waitForTimeout(600);
    assert.ok(!page.frames().some((x) => x.url().includes("evil.example")));
    await ctx.close();
});

await test("links from the original page open through the parent", async () => {
    const { ctx, page } = await open();
    await firstVersion(page);
    const f = sandboxFrame(page);
    const [popup] = await Promise.all([page.waitForEvent("popup", { timeout: 5000 }), f.click("[data-c=cta] a[href*=github]")]);
    assert.match(popup.url(), /github\.com\/Hypercookie/);
    await ctx.close();
});

await test("undo, redo, reset (undoable) and hold to compare", async () => {
    const { ctx, page } = await open();
    await firstVersion(page);
    await prompt(page, "brutalist");
    await waitStatus(page, /✦/);
    await page.waitForFunction(() => /2 changes/.test(document.querySelector("magic-bar").shadowRoot.querySelector(".count").textContent));
    await barClick(page, ".undo");
    assert.match(await barText(page, ".count"), /1 change/);
    await barClick(page, ".undo");
    assert.match(await barText(page, ".count"), /original look/);
    assert.equal(await page.locator("iframe").count(), 0);
    assert.notEqual(await page.evaluate(() => document.documentElement.dataset.magic), "on");
    await barClick(page, ".redo");
    await page.waitForSelector("iframe[sandbox]");
    await barClick(page, ".redo");
    assert.match(await barText(page, ".count"), /2 changes/);
    await barClick(page, ".reset");
    assert.match(await barText(page, ".count"), /original look/);
    assert.equal(await page.locator("iframe").count(), 0);
    await shot(page, "04-after-reset-desktop-light");
    await barClick(page, ".undo");
    await page.waitForSelector("iframe[sandbox]");
    assert.match(await barText(page, ".count"), /2 changes/);
    // compare: the original shows while held
    const cmp = bar(page).locator(".cmp");
    await cmp.hover();
    await page.mouse.down();
    assert.equal(await page.evaluate(() => document.querySelector("iframe").style.visibility), "hidden");
    await page.mouse.up();
    assert.equal(await page.evaluate(() => document.querySelector("iframe").style.visibility), "");
    await ctx.close();
});

await test("hard checks reject malicious output; nothing changes", async () => {
    const { ctx, page } = await open();
    await firstVersion(page);
    await prompt(page, "do something evil");
    await waitStatus(page, /couldn't make that spell/);
    assert.match(await barText(page, ".count"), /1 change/);
    await ctx.close();
});

await test("reviewer rejects a version that removes the CV", async () => {
    const { ctx, page } = await open();
    await firstVersion(page);
    await prompt(page, "hide the cv");
    await waitStatus(page, /couldn't make that spell/);
    assert.match(await barText(page, ".count"), /1 change/);
    await ctx.close();
});

await test("missing CV parts trigger one automatic fix", async () => {
    const { ctx, page } = await open();
    await firstVersion(page);
    await prompt(page, "drop the intro");
    await waitStatus(page, /folded away/, 12000);
    const f = sandboxFrame(page);
    await page.waitForTimeout(300);
    assert.match(await sandboxFrame(page).textContent("[data-c=intro]"), /Java backend developer/);
    assert.match(await barText(page, ".count"), /2 changes/, "the fix replaces the broken step instead of adding one");
    void f;
    await ctx.close();
});

await test("magic in the frame's terminal and chip focus the bar's prompt (never auto-submit)", async () => {
    const { ctx, page } = await open();
    await firstVersion(page);
    const f = sandboxFrame(page);
    await f.fill("#term-in", "magic make it green");
    await f.press("#term-in", "Enter");
    await page.waitForFunction(() => document.querySelector("magic-bar").shadowRoot.querySelector("input").value === "make it green");
    assert.match(await barText(page, ".count"), /1 change/);
    await ctx.close();
});

await test("effects: canvas snow runs inside the frame", async () => {
    const { ctx, page } = await open({ dark: true });
    await firstVersion(page, "make it snow, dark");
    const f = sandboxFrame(page);
    assert.equal(await f.locator("canvas#fx").count(), 1);
    await page.waitForTimeout(500);
    await shot(page, "05-snow-desktop-dark");
    await ctx.close();
});

await test("watchdog: a version that never started is skipped on reload", async () => {
    const { ctx, page } = await open();
    await firstVersion(page);
    await page.evaluate(() => sessionStorage.setItem("magic.boot", "1"));
    await page.reload();
    await waitStatus(page, /froze or broke/);
    assert.equal(await page.locator("iframe").count(), 0);
    assert.match(await barText(page, ".count"), /original look/);
    await barClick(page, ".redo");
    await page.waitForSelector("iframe[sandbox]");
    await ctx.close();
});

await test("?original shows the untouched page even with a saved version", async () => {
    const { ctx, page } = await open();
    await firstVersion(page);
    await page.goto(BASE + "?original");
    await page.waitForTimeout(400);
    assert.equal(await page.locator("iframe").count(), 0);
    assert.ok(await page.isVisible("h1"));
    await ctx.close();
});

await test("phone, light and dark: bar fits, frame below it, no horizontal scroll", async () => {
    for (const dark of [false, true]) {
        const { ctx, page, errors } = await open({ mobile: true, dark });
        await shot(page, `06-default-phone-${dark ? "dark" : "light"}`);
        await firstVersion(page, dark ? "brutalist" : "newspaper");
        const box = await bar(page).boundingBox();
        const top = await page.evaluate(() => parseFloat(document.querySelector("iframe").style.top));
        assert.ok(Math.abs(box.height - top) <= 1, `frame starts under the bar (${box.height} vs ${top})`);
        assert.ok(box.width <= 390 + 1);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await page.waitForTimeout(400);
        await shot(page, `07-version-phone-${dark ? "dark" : "light"}`);
        assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
        await ctx.close();
    }
});

await test("phone: 'render this as a snake game' gives a playable touch game that reveals the CV", async () => {
    const { ctx, page, errors } = await open({ mobile: true });
    const bodies = [];
    page.on("request", (r) => r.method() === "POST" && r.url().includes("/api/magic") && bodies.push(JSON.parse(r.postData())));
    await firstVersion(page, "render this as a snake game");
    assert.equal(bodies[0].device.touch, true, "the wish says it comes from a touch screen");
    assert.equal(bodies[0].device.mobile, true);
    assert.ok(bodies[0].device.w <= 400);
    const f = sandboxFrame(page);
    await f.waitForSelector("#sg-c");
    const canvas = await f.locator("#sg-c").boundingBox();
    assert.ok(canvas.width >= 180 && canvas.width <= 390, `board fits the phone (${canvas.width})`);
    for (const d of ["up", "down", "left", "right"]) {
        const b = await f.locator(`#sg .pad [data-d=${d}]`).boundingBox();
        assert.ok(b.width >= 44 && b.height >= 44, `${d} button is a real tap target`);
    }
    assert.equal(await f.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no horizontal scroll in the frame");
    // the game runs: the board changes between frames
    const snap = () => f.evaluate(() => document.getElementById("sg-c").toDataURL());
    const a = await snap();
    await f.tap("#sg .pad [data-d=down]");
    await page.waitForTimeout(500);
    assert.notEqual(await snap(), a);
    await shot(page, "10-snake-phone-light");
    // the CV stays one tap away
    await f.tap("#sg-exit");
    assert.ok(await f.isVisible("h1"));
    assert.ok(await f.isVisible("[data-c=intro]"));
    assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
    await ctx.close();
});

await test("phone: the bar has big tap targets and a 16px input (no zoom on focus)", async () => {
    const { ctx, page } = await open({ mobile: true });
    await firstVersion(page, "upside down");
    const sizes = await bar(page).evaluate((b) => {
        const r = b.shadowRoot;
        const h = (s) => r.querySelector(s).getBoundingClientRect().height;
        return { undo: h(".undo"), reset: h(".reset"), send: h(".send"), font: parseFloat(getComputedStyle(r.querySelector("input")).fontSize) };
    });
    assert.ok(sizes.undo >= 36 && sizes.reset >= 36 && sizes.send >= 36, JSON.stringify(sizes));
    assert.ok(sizes.font >= 16);
    assert.ok(parseFloat(await page.evaluate(() => getComputedStyle(document.getElementById("term-in")).fontSize)) >= 16, "terminal input doesn't zoom either");
    await page.waitForTimeout(300);
    await shot(page, "11-flip-phone-light");
    await ctx.close();
});

await test("desktop: the snake game works with the keyboard too", async () => {
    const { ctx, page } = await open();
    const bodies = [];
    page.on("request", (r) => r.method() === "POST" && r.url().includes("/api/magic") && bodies.push(JSON.parse(r.postData())));
    await firstVersion(page, "a snake game that reveals my CV");
    assert.equal(bodies[0].device.touch, false);
    const f = sandboxFrame(page);
    await f.waitForSelector("#sg-c");
    await f.click("#sg-c");
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(400);
    await shot(page, "12-snake-desktop-light");
    await ctx.close();
});

await test("the model's verbatim CV (CV_TEXT) matches the page", async () => {
    const { ctx, page } = await open();
    const pieces = await page.evaluate(() => {
        const n = (e) => e.textContent.replace(/\s+/g, " ").trim();
        const q = (s) => [...document.querySelectorAll(s)];
        return [
            n(q("h1")[0]),
            n(q("[data-c=intro]")[0]),
            ...q("[data-c=facts] dd").map(n),
            ...q("[data-c=org]").map(n),
            ...q("[data-c=role]").flatMap((e) => n(e).split(/\s+·\s+/)),
            ...q("[data-c=tags] a").map(n),
            ...q("a[href]:not([data-c=tags] a)").map((a) => a.getAttribute("href")).filter((h) => /^(https?:|mailto:|impressum|datenschutz)/.test(h) && !/k3s\.io|512kb/.test(h)),
        ];
    });
    for (const p of pieces) assert.ok(CV_TEXT.includes(p), `CV_TEXT is missing "${p}" (update server/lib/llm.mjs)`);
    await ctx.close();
});

for (const mobile of [false, true]) {
    await test(`${mobile ? "phone" : "desktop"}: a cocktail theme may rebuild the page from scratch, as long as the CV information stays`, async () => {
        const { ctx, page, errors } = await open({ mobile, dark: mobile });
        await firstVersion(page, "make this cocktail themed");
        const f = sandboxFrame(page);
        await f.waitForSelector("#bar .drink");
        assert.equal(await f.locator("body > main").count(), 0, "the original structure is gone");
        assert.equal(await f.locator("#bar .drink").count(), 6);
        await page.waitForTimeout(1800); // the frame's information check runs ~1.2 s after load
        assert.match(await barText(page, ".status"), /on the menu/, "no 'parts went missing' fix was needed");
        assert.match(await barText(page, ".count"), /1 change/);
        assert.equal(await f.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no horizontal scroll");
        await shot(page, `13-cocktail-${mobile ? "phone-dark" : "desktop-light"}`);
        if (!mobile) {
            const [popup] = await Promise.all([page.waitForEvent("popup", { timeout: 5000 }), f.click("#bar a[href*=knime]")]);
            assert.match(popup.url(), /knime\.com/);
        }
        assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
        await ctx.close();
    });
}

await test("light and dark: the wish carries the scheme, the version follows the system setting live", async () => {
    const { ctx, page, errors } = await open({ dark: false });
    const bodies = [];
    page.on("request", (r) => r.method() === "POST" && r.url().includes("/api/magic") && bodies.push(JSON.parse(r.postData())));
    await firstVersion(page, "make this cocktail themed");
    assert.equal(bodies[0].device.dark, false);
    const f = sandboxFrame(page);
    await f.waitForSelector("#bar .drink");
    const colours = () => f.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, fg: getComputedStyle(document.body).color }));
    const light = await colours();
    await shot(page, "15-cocktail-desktop-light");
    await page.emulateMedia({ colorScheme: "dark" }); // the visitor switches the OS theme while looking at it
    await page.waitForTimeout(300);
    const dark = await colours();
    assert.notEqual(light.bg, dark.bg, "background follows the scheme without a reload");
    assert.equal(await page.evaluate(() => document.querySelector("iframe").style.background), "rgb(11, 13, 18)", "frame backdrop follows too");
    await shot(page, "16-cocktail-desktop-dark");
    // contrast stays readable in both
    const lum = (c) => {
        const [r, g, b] = c.match(/\d+/g).map(Number).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = ({ bg, fg }) => (Math.max(lum(bg), lum(fg)) + 0.05) / (Math.min(lum(bg), lum(fg)) + 0.05);
    assert.ok(ratio(light) > 7 && ratio(dark) > 7, `contrast ${ratio(light).toFixed(1)} / ${ratio(dark).toFixed(1)}`);
    // the next wish says "dark"
    await prompt(page, "pink");
    await waitStatus(page, /✦/);
    assert.equal(bodies.at(-1).device.dark, true);
    assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
    await ctx.close();
});

await test("phone: the snake game in light and dark", async () => {
    for (const dark of [false, true]) {
        const { ctx, page } = await open({ mobile: true, dark });
        await firstVersion(page, "snake game");
        const f = sandboxFrame(page);
        await f.waitForSelector("#sg-c");
        const bg = await f.evaluate(() => getComputedStyle(document.getElementById("sg")).backgroundColor);
        assert.equal(bg, dark ? "rgb(11, 13, 18)" : "rgb(237, 232, 223)");
        await page.waitForTimeout(300);
        await shot(page, `17-snake-phone-${dark ? "dark" : "light"}`);
        await ctx.close();
    }
});

await test("phone: a 90s newspaper restyle", async () => {
    const { ctx, page } = await open({ mobile: true });
    await firstVersion(page, "90s newspaper");
    await page.waitForTimeout(400);
    await shot(page, "14-newspaper-phone-light");
    await ctx.close();
});

await test("desktop dark: default page and a version", async () => {
    const { ctx, page } = await open({ dark: true });
    await shot(page, "08-default-desktop-dark");
    await firstVersion(page, "make it brutalist");
    await page.waitForTimeout(400);
    await shot(page, "09-version-desktop-dark");
    await ctx.close();
});

await browser.close();
server.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed · screenshots in ${SHOTS}`);
process.exit(failed ? 1 : 0);
