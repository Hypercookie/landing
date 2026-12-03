// Builds the delivered site into dist/: src/ minified. HTML (html-minifier-next), CSS (Tailwind's
// --minify, lightningcss) and JS (terser) through the `minify` package; SVGs lose whitespace and
// comments. No source maps. `node scripts/build.mjs [outDir]`
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join, extname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { minify } from "minify";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "src");
const OUT = process.argv[2] ? join(process.cwd(), process.argv[2]) : join(ROOT, "dist");
// sources only; output.css is rebuilt minified
const SKIP = new Set(["styles.css", "output.css"]);

const terser = {
    module: true,
    ecma: 2020,
    compress: { passes: 3, unsafe_arrows: true, pure_getters: true },
    mangle: { toplevel: true },
    format: { comments: false },
};
const html = {
    collapseWhitespace: true,
    removeComments: true,
    removeAttributeQuotes: true,
    removeRedundantAttributes: true,
    removeScriptTypeAttributes: true,
    removeStyleLinkTypeAttributes: true,
    useShortDoctype: true,
    collapseBooleanAttributes: true,
    removeOptionalTags: false,
    removeEmptyAttributes: false,
    minifyCSS: true,
    minifyJS: true,
};

async function files(dir) {
    const out = [];
    for (const e of await readdir(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) out.push(...(await files(p)));
        else out.push(p);
    }
    return out;
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
let before = 0;
let after = 0;
for (const f of await files(SRC)) {
    const rel = relative(SRC, f);
    if (SKIP.has(rel)) continue;
    const dest = join(OUT, rel);
    await mkdir(join(dest, ".."), { recursive: true });
    const ext = extname(f);
    const src = await readFile(f, "utf8").catch(() => null);
    let min = null;
    if (ext === ".js") min = await minify.js(src, { js: { type: "terser", terser } });
    else if (ext === ".html") min = await minify.html(src, { html });
    else if (ext === ".svg")
        min = src
            .replace(/<!--[\s\S]*?-->/g, "")
            .replace(/>\s+</g, "><")
            .replace(/\s{2,}/g, " ")
            .trim();
    if (min === null) {
        await cp(f, dest);
        continue;
    }
    before += Buffer.byteLength(src);
    after += Buffer.byteLength(min);
    await writeFile(dest, min);
}
execFileSync(join(ROOT, "node_modules/.bin/tailwindcss"), ["-i", join(SRC, "styles.css"), "-o", join(OUT, "output.css"), "--minify"], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`dist: html/js/svg ${before} -> ${after} bytes; output.css ${(await readFile(join(OUT, "output.css"))).length} bytes`);
// the size budget: a build over it fails
execFileSync(process.execPath, [join(ROOT, "scripts/size.mjs"), OUT], { stdio: "inherit" });
