// Size budget: everything the home page delivers, counted together the way the 512KB Club counts
// (uncompressed bytes): the HTML, the stylesheet, the fonts Latin text loads, the images, the page
// script and the whole wish code (src/magic/, loaded when the wish window opens, but counted).
// Fails (exit 1) above the budget. `node scripts/size.mjs [dir] [--max bytes]`
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const flag = args.indexOf("--max");
// 250 KB is the club's line; the budget keeps 50 KB of headroom below it
export const BUDGET = Number(flag >= 0 ? args[flag + 1] : process.env.SIZE_BUDGET || 200_000);
const dir = args.find((a, i) => !a.startsWith("--") && i !== flag + 1) || fileURLToPath(new URL("../dist", import.meta.url));

// Does a unicode-range ("U+0-FF, U+2??, U+131") include code point cp?
function covers(range, cp) {
    return range.split(",").some((part) => {
        const [a, b] = part.trim().replace(/^U\+/i, "").split("-");
        const lo = parseInt(a.replace(/\?/g, "0"), 16);
        const hi = parseInt((b ?? a).replace(/\?/g, "F"), 16);
        return cp >= lo && cp <= hi;
    });
}

export async function pageFiles(dir) {
    const html = await readFile(join(dir, "index.html"), "utf8");
    const files = new Set(["index.html"]);
    const attr = (re) => [...html.matchAll(re)].map((m) => m[1].replace(/^\//, ""));
    for (const f of attr(/<link[^>]*rel=["']?stylesheet["']?[^>]*href=["']?([^"' >]+)/g)) files.add(f);
    for (const f of attr(/<script[^>]*src=["']?([^"' >]+)/g)) files.add(f);
    for (const f of attr(/<img[^>]*src=["']?([^"' >]+)/g)) if (!f.startsWith("data:")) files.add(f);
    // fonts: the faces whose unicode-range covers Basic Latin (what the page's text loads)
    for (const css of [...files].filter((f) => f.endsWith(".css"))) {
        const text = await readFile(join(dir, css), "utf8");
        for (const face of text.match(/@font-face\s*{[^}]*}/g) ?? []) {
            const url = face.match(/url\(["']?([^"')]+)/)?.[1];
            const range = face.match(/unicode-range:([^;}]*)/)?.[1] ?? "U+0000-10FFFF";
            if (url && covers(range, 0x41)) files.add(join(css, "..", url).replace(/^\.\//, ""));
        }
    }
    for (const f of await readdir(join(dir, "magic"))) files.add(`magic/${f}`);
    const rows = [];
    for (const f of files) rows.push([f, (await stat(join(dir, f))).size]);
    return rows.sort((a, b) => b[1] - a[1]);
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const rows = await pageFiles(dir);
    const total = rows.reduce((a, r) => a + r[1], 0);
    for (const [f, n] of rows) console.log(`${String(n).padStart(8)}  ${f}`);
    console.log(`${String(total).padStart(8)}  total (${(total / 1000).toFixed(1)} kB, budget ${(BUDGET / 1000).toFixed(0)} kB)`);
    if (total > BUDGET) {
        console.error(`size budget exceeded by ${total - BUDGET} bytes`);
        process.exit(1);
    }
}
