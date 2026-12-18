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

// The postal address on the legal pages (Impressum, Datenschutz) is not in the public repository:
// the sources carry a marker comment, and the build puts the address in its place. It comes from
// LEGAL_ADDRESS (lines separated by newlines) or the file LEGAL_ADDRESS_FILE (the Docker build
// mounts the LEGAL_ADDRESS Actions secret there). REQUIRE_LEGAL_ADDRESS=1 (the published image)
// fails the build without it; otherwise a visible placeholder goes in.
const ADDRESS_MARKER = /<!-- LEGAL_ADDRESS\b[^>]*-->/g;
async function legalAddress() {
    let raw = process.env.LEGAL_ADDRESS || "";
    if (!raw && process.env.LEGAL_ADDRESS_FILE) raw = await readFile(process.env.LEGAL_ADDRESS_FILE, "utf8").catch(() => "");
    const lines = raw
        .split(/\r?\n|\\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    if (!lines.length) {
        if (process.env.REQUIRE_LEGAL_ADDRESS === "1") throw new Error("LEGAL_ADDRESS is required for this build (Impressum and Datenschutz need a postal address)");
        console.warn("build: LEGAL_ADDRESS not set, the legal pages get a placeholder");
        lines.push("[Anschrift: LEGAL_ADDRESS nicht gesetzt]");
    }
    const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return lines.map((l) => `${esc(l)}<br/>`).join("\n");
}
const ADDRESS = await legalAddress();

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
    let src = await readFile(f, "utf8").catch(() => null);
    if (ext === ".html") src = src.replace(ADDRESS_MARKER, ADDRESS);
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
