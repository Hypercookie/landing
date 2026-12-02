// Visual mocks for the restyle entry point and the "modified view" indicator. Not shipped: each
// mock is injected into the real page with Playwright and screenshotted (desktop + mobile, light +
// dark). Usage: node test/mocks/mocks.mjs <base-url> <out-dir>
import { chromium } from "../pw.mjs";

const [base = "http://localhost:3000", outDir = "/mnt/project-files/claude-fork/mocks"] = process.argv.slice(2);

// A sample "modified" look for the indicator mocks (what a generated version might do).
const SAMPLE_CSS = `:root{--color-ember:#e83e8c}*{border-radius:0!important}body{font-family:var(--font-mono)!important}h1{text-transform:uppercase}[data-c=facts]{border:3px solid currentColor;box-shadow:6px 6px 0 currentColor}`;

const UI_CSS = `
.mk{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:13px;line-height:1.4;box-sizing:border-box}
.mk *{box-sizing:border-box}
.mk-chip{display:inline-flex;align-items:center;gap:8px;margin-bottom:12px;padding:6px 12px;border-radius:999px;border:1px solid #ff5a1f;color:inherit;background:transparent;cursor:pointer}
.mk-chip b{color:#ff5a1f;font-weight:500}
.mk-sugg{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.mk-sugg span{padding:3px 10px;border-radius:999px;border:1px solid rgba(107,114,128,.45);color:#6b7280;font-size:12px}
.mk-panel{position:fixed;right:20px;bottom:20px;width:380px;max-width:calc(100vw - 24px);background:#1b1f2a;color:#ede8df;border-radius:22px;padding:16px;z-index:50}
.mk-panel .hd{display:flex;justify-content:space-between;color:#ede8df;margin-bottom:10px}
.mk-panel .hd i{font-style:normal;color:#6b7280}
.mk-panel .out{color:#a3a9b5;min-height:60px;white-space:pre-wrap}
.mk-panel .in{display:flex;gap:8px;margin-top:10px;padding:10px 12px;border-radius:14px;background:#0b0d12;color:#6b7280}
.mk-panel .in b{color:#ff5a1f}
.mk-panel .fine{margin-top:10px;font-size:11px;color:#6b7280}
.mk-fab{position:fixed;right:20px;bottom:20px;z-index:50;padding:12px 18px;border-radius:999px;background:#ff5a1f;color:#0b0d12;font-weight:500}
.mk-strip{background:#0b0d12;color:#ede8df;text-align:center;padding:8px 16px;font-size:12px}
.mk-strip b{color:#ff5a1f;font-weight:500}
.mk-bar{position:sticky;top:0;z-index:60;display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;justify-content:center;background:#ff5a1f;color:#0b0d12;padding:8px 16px;font-size:12px}
.mk-bar a{color:#0b0d12;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.mk-bar .btn{padding:3px 10px;border-radius:999px;background:#0b0d12;color:#ede8df;text-decoration:none}
.mk-pill{position:fixed;left:16px;bottom:16px;z-index:60;display:flex;gap:12px;align-items:center;padding:8px 14px;border-radius:999px;background:#0b0d12;color:#ede8df;font-size:12px;border:1px solid #ff5a1f}
.mk-pill i{width:8px;height:8px;border-radius:99px;background:#ff5a1f;display:inline-block}
.mk-pill a{color:#ff5a1f}
.mk-frame{position:fixed;inset:0;border:4px solid #ff5a1f;pointer-events:none;z-index:70}
.mk-tag{position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:71;background:#ff5a1f;color:#0b0d12;padding:4px 14px 6px;border-radius:0 0 14px 14px;font-size:12px}
.mk-tag a{color:#0b0d12;text-decoration:underline}
@media (max-width:639px){.mk-panel{left:8px;right:8px;bottom:8px;width:auto}.mk-bar{justify-content:flex-start}}
`;

const CHIPS = `<div class="mk mk-sugg"><span>make it brutalist</span><span>90s newspaper</span><span>calm and serif</span><span>high contrast</span></div>`;

const MOCKS = {
    "A1-hero-chip": {
        modified: false,
        html: () => {
            document.querySelector("#term").insertAdjacentHTML("afterbegin", `<button class="mk mk-chip">✻ Don't like this page? <b>Restyle it with Claude →</b></button>`);
        },
    },
    "A2-hero-claude-mode": {
        modified: false,
        html: (chips) => {
            const out = document.querySelector("#term-out");
            out.innerHTML = `<div class="text-steel">~ $ claude</div><div>✻ claude restyles this page, just for you. only the look changes. type a wish, /undo, /reset or /exit.</div>`;
            document.querySelector("#term-ps").innerHTML = `<span class="text-ember">✻</span> &gt;`;
            document.querySelector("#term-in").placeholder = "describe a look, e.g. 'brutalist and pink'";
            document.querySelector("#term label").insertAdjacentHTML("afterend", chips);
        },
    },
    "B1-floating-button": {
        modified: false,
        html: () => document.body.insertAdjacentHTML("beforeend", `<div class="mk mk-fab">✻ Don't like this page? Restyle it</div>`),
    },
    "B2-floating-panel": {
        modified: false,
        html: (chips) =>
            document.body.insertAdjacentHTML(
                "beforeend",
                `<div class="mk mk-panel"><div class="hd"><span>✻ claude · restyle this page</span><i>×</i></div><div class="out">tell me how this page should look.\nonly the look changes, the content stays.</div><div class="in"><b>&gt;</b> brutalist, pink, centred…</div>${chips}<div class="fine">your version lives in this tab only · prompts go to Anthropic via mlrjs.de</div></div>`,
            ),
    },
    "C1-header-and-strip": {
        modified: false,
        html: () => {
            document.body.insertAdjacentHTML("afterbegin", `<div class="mk mk-strip">✻ New: don't like how this page looks? <b>Ask Claude to restyle it</b>, just for you. <u>try it</u></div>`);
            document
                .querySelector("[data-c=nav]")
                .insertAdjacentHTML("afterbegin", `<a class="rounded-full border border-ember px-3 py-1.5 text-ember">✻ restyle</a>`);
        },
    },
    "M1-sticky-bar": {
        modified: true,
        html: () =>
            document.body.insertAdjacentHTML(
                "afterbegin",
                `<div class="mk mk-bar"><span>✻ You're viewing your own version of this page · 7 changes</span><a>undo</a><a>hold to compare</a><span class="btn">reset to original</span></div>`,
            ),
    },
    "M2-floating-pill": {
        modified: true,
        html: () => document.body.insertAdjacentHTML("beforeend", `<div class="mk mk-pill"><i></i>your version · 7 changes <a>undo</a><a>reset</a></div>`),
    },
    "M3-frame-and-tag": {
        modified: true,
        html: () => document.body.insertAdjacentHTML("beforeend", `<div class="mk-frame"></div><div class="mk mk-tag">modified view · <a>undo</a> · <a>reset</a></div>`),
    },
};

const VIEWPORTS = { desk: { width: 1440, height: 900 }, m: { width: 390, height: 844 } };

const browser = await chromium.launch();
for (const [name, mock] of Object.entries(MOCKS)) {
    for (const [vp, size] of Object.entries(VIEWPORTS)) {
        for (const scheme of ["light", "dark"]) {
            const page = await browser.newPage({ viewport: size, colorScheme: scheme, deviceScaleFactor: 1 });
            await page.route("**/api/rack", (r) => r.abort());
            await page.goto(base + "/index.html");
            await page.addStyleTag({ content: UI_CSS + "#restyle{display:none!important}" });
            if (mock.modified) await page.addStyleTag({ content: SAMPLE_CSS });
            await page.evaluate(`(${mock.html.toString()})(${JSON.stringify(CHIPS)})`);
            await page.evaluate(() => document.fonts.ready);
            await page.waitForTimeout(400); // let transition-colors settle
            await page.screenshot({ path: `${outDir}/${name}-${vp}-${scheme}.png` });
            await page.close();
        }
    }
}
await browser.close();
console.log("mocks written to", outDir);
