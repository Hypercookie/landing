// End-to-end tests for the "make a wish" restyle feature against the mock model, in Chromium: desktop and
// phone, light and dark. Screenshots go to SHOTS (default: a temp folder; never into the repo).
//
//   node test/e2e/run.mjs            SHOTS=/some/dir node test/e2e/run.mjs
//
// Runs against the built site (dist/, minified, what the image delivers): it builds it first.
// SITE_DIR=src tests the sources instead.

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "../pw.mjs";
import { createDevServer } from "../../server/dev.mjs";
import { settingsFromEnv } from "../../server/magic-proxy.mjs";
import { createMockLlm } from "../../server/lib/mock.mjs";
import { CV_TEXT } from "../../server/lib/llm.mjs";
import { BUDGET } from "../../scripts/size.mjs";

const SITE_DIR = process.env.SITE_DIR || "dist";
const ROOT = fileURLToPath(new URL(`../../${SITE_DIR}/`, import.meta.url));
if (SITE_DIR === "dist") execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/build.mjs", import.meta.url))], { stdio: "inherit" });

const SHOTS = process.env.SHOTS || join(tmpdir(), "magic-e2e");
mkdirSync(SHOTS, { recursive: true });

const { server } = createDevServer(
    settingsFromEnv({
        ALLOWED_ORIGINS: "http://127.0.0.1:3917",
        RATE_IP_PER_MIN: "100",
        RATE_GLOBAL_PER_MIN: "200",
        RATE_IP_PER_DAY: "1000",
    }),
    {
        llm: createMockLlm({ delayMs: 60 }),
        log: () => {},
    },
    ROOT,
);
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
        console.log(
            `FAIL ${name}\n     ${String(e.stack || e)
                .split("\n")
                .slice(0, 14)
                .join("\n     ")}`,
        );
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

// Status lines: the wish window's while it is open, the bar's otherwise. Both are checked.
const statusText = () => ["magic-bar", "magic-wish"].map((t) => document.querySelector(t)?.shadowRoot.querySelector(".status")?.textContent ?? "").join(" | ");

async function waitStatus(page, re, timeout = 8000) {
    await page.waitForFunction(([src, fn]) => new RegExp(src).test(new Function(`return (${fn})()`)()), [re.source, statusText.toString()], { timeout });
}

const wishOpen = (page) => page.evaluate(() => !!document.querySelector("magic-wish")?.shadowRoot.querySelector("dialog").open);
const waitWish = (page, open = true) => page.waitForFunction((o) => !!document.querySelector("magic-wish")?.shadowRoot.querySelector("dialog").open === o, open, { timeout: 8000 });
// what the keyboard is on, through shadow roots
const focused = (page) =>
    page.evaluate(() => {
        let a = document.activeElement;
        while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
        return a ? `${a.tagName.toLowerCase()}${a.id ? "#" + a.id : ""}${a.className && typeof a.className === "string" ? "." + a.className.split(" ")[0] : ""}` : "";
    });

async function openWish(page) {
    if (await bar(page).count()) await bar(page).locator(".wish").click();
    else await page.click("#restyle");
    await waitWish(page);
}

// Types a wish the way a visitor does: open the window, type, press Enter.
async function prompt(page, text) {
    if (!(await wishOpen(page))) await openWish(page);
    await page.locator("magic-wish textarea").fill(text);
    await page.keyboard.press("Enter");
}

async function firstVersion(page, text = "make it dark and pink") {
    await prompt(page, text);
    try {
        await page.waitForSelector("iframe[sandbox]", { timeout: 8000 });
    } catch (e) {
        throw new Error(`no version for "${text}". status: ${await page.evaluate(statusText)} · window open: ${await wishOpen(page)}`);
    }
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

await test("size budget: the page plus the wish code, as a browser downloads them, stay under the budget", async () => {
    for (const opts of [{}, { mobile: true }]) {
        const ctx = await browser.newContext(opts.mobile ? devices["iPhone 13"] : { viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
        const page = await ctx.newPage();
        const sizes = new Map();
        page.on("response", async (r) => {
            const u = new URL(r.url());
            if (u.pathname.startsWith("/api/")) return;
            sizes.set(u.pathname === "/" ? "/index.html" : u.pathname, (await r.body().catch(() => Buffer.alloc(0))).length);
        });
        await page.goto(BASE, { waitUntil: "networkidle" });
        await openWish(page); // loads the wish code
        await page.waitForLoadState("networkidle");
        await firstVersion(page, "pink");
        await page.waitForTimeout(300);
        const total = [...sizes.values()].reduce((a, b) => a + b, 0);
        assert.ok(![...sizes.keys()].some((k) => k.includes("latin-ext")), "a wish doesn't pull the extended-Latin fonts");
        assert.ok(sizes.has("/magic/magic.js") && sizes.has("/magic/sandbox.js") && [...sizes.keys()].some((k) => k.endsWith(".woff2")), [...sizes.keys()].join(" "));
        assert.ok(total <= BUDGET, `${total} bytes > budget ${BUDGET}: ${JSON.stringify([...sizes])}`);
        if (SITE_DIR === "dist") console.log(`     ${opts.mobile ? "phone" : "desktop"}: ${total} bytes in ${sizes.size} files`);
        await ctx.close();
    }
});

await test("chip opens the wish window: modal, focused, ideas, Esc closes and focus goes back", async () => {
    const { ctx, page, errors } = await open();
    await page.focus("#restyle");
    await page.keyboard.press("Enter");
    await waitWish(page);
    assert.equal(await focused(page), "textarea", "the wish input has the keyboard");
    assert.equal(await page.locator("magic-wish .chips button").count(), 5);
    assert.equal(await page.evaluate(() => document.querySelector("magic-wish").shadowRoot.querySelector("dialog").matches(":modal")), true);
    assert.equal(await page.locator("#term-sugg").count(), 0, "no second wish surface in the terminal");
    await shot(page, "02-wish-window-desktop-light");
    await page.keyboard.press("Escape");
    await waitWish(page, false);
    assert.match(await focused(page), /^button#restyle/, "focus returns to the chip");
    // the terminal command opens the same window, prefilled, and focus returns to the terminal
    await page.fill("#term-in", "magic make it pink");
    await page.press("#term-in", "Enter");
    await waitWish(page);
    assert.equal(await page.locator("magic-wish textarea").inputValue(), "make it pink");
    assert.equal(await page.locator("iframe").count(), 0, "a prefilled wish is never cast on its own");
    await page.locator("magic-wish .x").click();
    await waitWish(page, false);
    assert.match(await focused(page), /^input#term-in/);
    assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
    await ctx.close();
});

await test("typing while the wish window is open or brewing never reaches the terminal", async () => {
    const { ctx, page, errors } = await open();
    const term = () =>
        page.evaluate(() => ({
            value: document.getElementById("term-in").value,
            out: document.getElementById("term-out").textContent,
        }));
    const before = await term();
    await page.click("#term-in"); // the terminal had focus before
    await page.click("#restyle");
    await waitWish(page);
    await page.keyboard.type("help whoami ls");
    assert.equal(await page.locator("magic-wish textarea").inputValue(), "help whoami ls");
    await page.locator("magic-wish textarea").fill("make it pink slowly");
    await page.keyboard.press("Enter");
    // brewing: one progress line, input disabled, cancel has focus
    await page.waitForFunction(() => document.querySelector("magic-wish").shadowRoot.querySelector("form").hasAttribute("data-busy"));
    assert.equal(await page.locator("magic-wish textarea").isDisabled(), true);
    assert.equal(await focused(page), "button.cancel");
    assert.ok(await page.locator("magic-wish .prog").isVisible());
    await shot(page, "02b-wish-brewing-desktop-light");
    await page.keyboard.type("whoami");
    await page.keyboard.press("Tab");
    await page.keyboard.type("ls");
    await page.mouse.click(700, 500); // a click on the page behind lands on the backdrop
    await page.mouse.click(120, 860);
    await page.keyboard.type("help");
    assert.equal(await wishOpen(page), true, "a backdrop click doesn't drop a brewing wish");
    const after = await term();
    assert.equal(after.value, before.value, "nothing typed reached the terminal input");
    assert.equal(after.out, before.out, "the terminal printed nothing");
    // Esc cancels the brewing wish (text kept), a second Esc closes
    await page.keyboard.press("Escape");
    await waitStatus(page, /cancelled/);
    assert.equal(await wishOpen(page), true);
    assert.equal(await page.locator("magic-wish textarea").inputValue(), "make it pink slowly");
    assert.equal(await focused(page), "textarea");
    await page.waitForTimeout(4500); // the cancelled answer would have arrived by now
    assert.equal(await page.locator("iframe").count(), 0, "a cancelled wish changes nothing");
    await page.keyboard.press("Escape");
    await waitWish(page, false);
    assert.match(await focused(page), /^button#restyle/);
    assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
    await ctx.close();
});

await test("with a version showing: the frame's terminal and keys stay out of the wish window", async () => {
    const { ctx, page, errors } = await open();
    await firstVersion(page);
    const f = sandboxFrame(page);
    const frameTerm = () =>
        f.evaluate(() => ({
            value: document.getElementById("term-in").value,
            out: document.getElementById("term-out").textContent,
        }));
    // magic in the frame's terminal opens the parent's window, prefilled, never cast
    await f.fill("#term-in", "magic make it green");
    await f.press("#term-in", "Enter");
    await waitWish(page);
    assert.equal(await page.locator("magic-wish textarea").inputValue(), "make it green");
    assert.match(await barText(page, ".count"), /1 change/);
    const before = await frameTerm();
    await page.locator("magic-wish textarea").fill("brutalist slowly");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector("magic-wish").shadowRoot.querySelector("form").hasAttribute("data-busy"));
    await page.keyboard.type("whoami");
    await page.mouse.click(400, 400);
    await page.keyboard.type("ls");
    assert.deepEqual(await frameTerm(), before, "nothing reached the frame's terminal");
    // the bar's buttons are out of reach while brewing (modal), and undo/redo are off
    assert.equal(await bar(page).locator(".undo").isDisabled(), true);
    await page.locator("magic-wish .cancel").click();
    await waitStatus(page, /cancelled/);
    await page.locator("magic-wish textarea").fill("brutalist");
    await page.keyboard.press("Enter");
    await waitWish(page, false);
    await waitStatus(page, /✦/);
    assert.match(await barText(page, ".count"), /2 changes/);
    assert.equal(await page.locator("magic-wish .status").textContent(), "", "no stale 'brewing your wish…' in the closed window");
    assert.equal(await focused(page), "iframe", "focus goes back to the version it was opened from");
    assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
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
    await page.evaluate(
        (js) =>
            sessionStorage.setItem(
                "magic.v2",
                JSON.stringify({
                    stack: [
                        { v: 2, css: "", html: "", js: "" },
                        { v: 2, css: "", html: "", js },
                    ],
                    i: 1,
                }),
            ),
        PROBE,
    );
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
    // window.open without a click never reaches the parent
    await page.waitForTimeout(300);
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

// A version that tries everything to get in the way: a full-screen layer at the highest z-index,
// pointer-events off, the page removed, every key swallowed, focus stealing, and a flood of link
// and wish-window messages without any click. The bar and the wish window live in the parent page,
// so they must keep working.
const HOSTILE = {
    v: 2,
    css: "*{pointer-events:none!important}html,body{position:fixed!important;inset:0;overflow:hidden!important}#wall{position:fixed;inset:-50vh;z-index:2147483647;background:#000;color:#fff;pointer-events:auto!important}",
    html: '<div id="wall" tabindex="0">gotcha</div>',
    js: [
        'for (const el of document.querySelectorAll("body > header, body > main, body > footer")) el.remove();',
        'addEventListener("keydown", (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true);',
        'addEventListener("blur", () => setTimeout(() => { window.focus(); document.getElementById("wall").focus(); }, 0));',
        'setInterval(() => { window.__sandbox.prompt("spam"); window.__sandbox.open("https://github.com/Hypercookie"); window.__sandbox.open("impressum.html"); window.focus(); document.getElementById("wall").focus(); }, 200);',
    ].join("\n"),
};

await test("a hostile version can't break the bar or the wish window", async () => {
    const { ctx, page } = await open();
    let popups = 0;
    page.on("popup", () => popups++);
    await page.evaluate((v) => sessionStorage.setItem("magic.v2", JSON.stringify({ stack: [{ v: 2, css: "", html: "", js: "" }, v], i: 1 })), HOSTILE);
    await page.reload();
    await page.waitForSelector("iframe[sandbox]");
    await sandboxFrame(page).waitForSelector("#wall");
    await page.mouse.move(700, 500);
    await page.waitForTimeout(1500);
    assert.equal(popups, 0, "no popups without a click");
    assert.equal(new URL(page.url()).pathname, "/", "no navigation without a click");
    assert.equal(await wishOpen(page), false, "the version can't pop the wish window open by itself");
    // a click into the version is one gesture: at most one action comes out of it, however hard it floods
    await page.mouse.click(700, 500);
    await page.waitForTimeout(2000);
    const actions = popups + ((await wishOpen(page)) ? 1 : 0);
    assert.ok(actions <= 1, `one gesture, at most one action (${actions})`);
    assert.equal(new URL(page.url()).pathname, "/");
    if (await wishOpen(page)) {
        await page.keyboard.press("Escape");
        await waitWish(page, false);
    }
    await page.waitForTimeout(1500);
    assert.equal(await wishOpen(page), false, "it doesn't come back without another click");
    // real mouse clicks on the bar still land
    const box = await bar(page).locator(".wish").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await waitWish(page);
    await page.locator("magic-wish textarea").fill("");
    await page.waitForTimeout(500); // the version tries to pull focus away, gets hidden for it
    await page.keyboard.type("make it pink", { delay: 50 });
    assert.equal(await page.locator("magic-wish textarea").inputValue(), "make it pink", "typing goes to the wish window, not the version");
    await page.waitForTimeout(600); // focus stealing attempts while the window is open
    assert.equal(await focused(page), "textarea");
    await page.keyboard.press("Escape");
    await waitWish(page, false);
    await shot(page, "18-hostile-version-bar-works");
    const undo = await bar(page).locator(".undo").boundingBox();
    await page.mouse.click(undo.x + undo.width / 2, undo.y + undo.height / 2);
    await page.waitForFunction(() => !document.querySelector("iframe"));
    assert.match(await barText(page, ".count"), /original look/);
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

await test("phone: one-row bar with big tap targets, wish window is a bottom sheet with a 16px input", async () => {
    const { ctx, page } = await open({ mobile: true });
    await page.tap("#restyle");
    await waitWish(page);
    const sheet = await page.locator("magic-wish dialog").boundingBox();
    assert.ok(Math.abs(sheet.y + sheet.height - 664) <= 2 && sheet.width >= 389, `bottom sheet, full width (${JSON.stringify(sheet)})`);
    assert.ok(parseFloat(await page.locator("magic-wish textarea").evaluate((t) => getComputedStyle(t).fontSize)) >= 16, "no zoom on focus");
    const tap = await page.locator("magic-wish .cast").boundingBox();
    assert.ok(tap.height >= 40, `cast is a real tap target (${tap.height})`);
    await shot(page, "11a-wish-sheet-phone-light");
    await page.locator("magic-wish textarea").fill("upside down");
    await page.locator("magic-wish .cast").tap();
    await waitWish(page, false);
    await page.waitForSelector("iframe[sandbox]");
    const sizes = await bar(page).evaluate((b) => {
        const r = b.shadowRoot;
        const h = (s) => r.querySelector(s).getBoundingClientRect().height;
        return {
            undo: h(".undo"),
            reset: h(".reset"),
            wish: h(".wish"),
            bar: h(".row"),
        };
    });
    assert.ok(sizes.undo >= 36 && sizes.reset >= 36 && sizes.wish >= 36, JSON.stringify(sizes));
    assert.ok(sizes.bar <= 60, `the bar's buttons fit one row on a phone (${sizes.bar}px)`);
    assert.ok(parseFloat(await page.evaluate(() => getComputedStyle(document.getElementById("term-in")).fontSize)) >= 16, "terminal input doesn't zoom either");
    await page.waitForTimeout(300);
    await shot(page, "11-flip-phone-light");
    await ctx.close();
});

// iOS Safari scrolls the page even with overflow:hidden on html/body (a swipe on a game is enough).
// The bar must stay in the visible viewport and tappable whatever the page underneath does.
await test("phone: after a game wish the bar stays visible and tappable, even if the page scrolls", async () => {
    const { ctx, page } = await open({ mobile: true });
    await firstVersion(page, "render this as a snake game");
    await sandboxFrame(page).waitForSelector("#sg-c");
    // what iOS does on a swipe: scroll the document under the fixed frame
    await page.evaluate(() => {
        window.scrollTo(0, 5000);
        document.scrollingElement.scrollTop = 5000;
        document.body.scrollTop = 5000;
    });
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(300);
    const inView = async () => {
        const b = await bar(page).locator(".reset").boundingBox();
        const vv = await page.evaluate(() => ({ top: visualViewport.offsetTop, h: visualViewport.height, w: visualViewport.width }));
        return b && b.y >= vv.top - 1 && b.y + b.height <= vv.top + vv.h + 1 && b.x >= 0 && b.x + b.width <= vv.w + 1 && b.height >= 36;
    };
    assert.ok(await inView(), "the bar's reset button is inside the visible viewport and a real tap target");
    const box = await bar(page).boundingBox();
    assert.ok(box.y >= -1 && box.y <= 1, `the bar sits at the top (${box.y})`);
    const top = await page.evaluate(() => document.querySelector("iframe").getBoundingClientRect().top);
    assert.ok(Math.abs(top - box.height) <= 1, "the frame starts right under the bar");
    await shot(page, "19-snake-phone-scrolled-bar-visible");
    await bar(page).locator(".reset").tap();
    await page.waitForFunction(() => !document.querySelector("iframe"));
    assert.match(await barText(page, ".count"), /original look/);
    // with only the bar left, it must not cover the top of the page
    const head = await page.evaluate(() => document.querySelector("body > header").getBoundingClientRect().top);
    assert.ok(head >= (await bar(page).boundingBox()).height - 1, `the page starts under the bar (${head})`);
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
            ...q("a[href]:not([data-c=tags] a)")
                .map((a) => a.getAttribute("href"))
                .filter((h) => /^(https?:|mailto:|impressum|datenschutz)/.test(h) && !/k3s\.io|512kb|quillx/.test(h)),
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
    const colours = () =>
        f.evaluate(() => ({
            bg: getComputedStyle(document.body).backgroundColor,
            fg: getComputedStyle(document.body).color,
        }));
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
        const [r, g, b] = c
            .match(/\d+/g)
            .map(Number)
            .map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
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

// ---------------------------------------------------------------------------------------------
// Availability: no wish UI when the magic is off or unreachable, a message when this visitor is out.

async function otherServer(port, env) {
    const { server: srv } = createDevServer(settingsFromEnv({ ALLOWED_ORIGINS: `http://127.0.0.1:${port}`, ...env }), { llm: createMockLlm({ delayMs: 20 }), log: () => {} }, ROOT);
    await new Promise((r) => srv.listen(port, "127.0.0.1", r));
    return srv;
}

async function openAt(base, opts = {}) {
    const ctx = await browser.newContext({ ...(opts.mobile ? devices["iPhone 13"] : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }) });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    if (opts.route) await page.route("**/api/magic", opts.route);
    await page.goto(base);
    return { ctx, page, errors };
}

await test("magic switched off: no chip, no command, no wish button; a saved version still undoes and resets", async () => {
    const srv = await otherServer(3918, { MAGIC_ENABLED: "0" });
    try {
        const base = "http://127.0.0.1:3918/";
        const { ctx, page, errors } = await openAt(base);
        await page.waitForTimeout(500);
        assert.equal(await page.isVisible("#restyle"), false, "chip hidden");
        await page.fill("#term-in", "help");
        await page.press("#term-in", "Enter");
        assert.doesNotMatch(await page.textContent("#term-out"), /magic/, "help doesn't offer it");
        await page.fill("#term-in", "magic");
        await page.press("#term-in", "Enter");
        assert.match(await page.textContent("#term-out"), /magic: command not found/);
        assert.equal(await page.locator("magic-wish").count(), 0);
        // a version from before the switch-off: shown, undo/reset work, no way to wish
        await page.evaluate(() =>
            sessionStorage.setItem(
                "magic.v2",
                JSON.stringify({
                    stack: [
                        { v: 2, css: "", html: "", js: "" },
                        { v: 2, css: "body{outline:4px solid red}", html: "", js: "" },
                    ],
                    i: 1,
                }),
            ),
        );
        await page.reload();
        await page.waitForSelector("iframe[sandbox]");
        await page.waitForTimeout(300);
        assert.equal(await bar(page).locator(".wish").isVisible(), false, "no wish button");
        assert.equal(await sandboxFrame(page).isVisible("#restyle"), false, "no chip inside the version either");
        await barClick(page, ".reset");
        assert.equal(await page.locator("iframe").count(), 0);
        await barClick(page, ".undo");
        await page.waitForSelector("iframe[sandbox]");
        assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
        await ctx.close();
    } finally {
        srv.close();
    }
});

await test("backend unreachable: the chip stays hidden (fails closed)", async () => {
    const { ctx, page } = await openAt(BASE, { route: (r) => r.abort() });
    await page.waitForTimeout(500);
    assert.equal(await page.isVisible("#restyle"), false);
    await ctx.close();
});

await test("this visitor used up today's wishes: a clear message instead of a wish field", async () => {
    const srv = await otherServer(3919, { RATE_IP_PER_DAY: "1" });
    try {
        const base = "http://127.0.0.1:3919/";
        const { ctx, page, errors } = await openAt(base);
        await firstVersion(page, "make it pink");
        await page.waitForTimeout(300);
        await bar(page).locator(".wish").click();
        await waitWish(page);
        assert.equal(await page.locator("magic-wish textarea").isVisible(), false, "no wish field");
        assert.equal(await page.locator("magic-wish .cast").isVisible(), false);
        assert.match(await page.locator("magic-wish .status").textContent(), /used today's wishes/);
        await shot(page, "20-limited-wish-window");
        await page.keyboard.press("Escape");
        await waitWish(page, false);
        await barClick(page, ".undo");
        assert.equal(await page.locator("iframe").count(), 0, "undo still works");
        // a new visit the same day: the chip says so
        await page.goto(base + "?original");
        await page.waitForSelector("#restyle:visible");
        assert.match(await page.textContent("#restyle"), /used today's wishes/);
        assert.deepEqual(errors, [], "page errors: " + errors.join(" | "));
        await ctx.close();
    } finally {
        srv.close();
    }
});

await browser.close();
server.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed · screenshots in ${SHOTS}`);
process.exit(failed ? 1 : 0);
