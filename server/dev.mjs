// Local development: serves src/ and mounts the proxy at /api/magic on the same origin, the way
// the ingress does in production. `MAGIC_MOCK=1 node server/dev.mjs` needs no API key.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createProxy, settingsFromEnv } from "./magic-proxy.mjs";

// SITE_DIR=dist serves the built (minified) site, the way the image delivers it
const ROOT = fileURLToPath(new URL(`../${process.env.SITE_DIR || "src"}/`, import.meta.url));
const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css",
    ".js": "text/javascript",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
};

export function createDevServer(settings, opts, root = ROOT) {
    const proxy = createProxy(settings, opts);
    const server = http.createServer(async (req, res) => {
        const path = new URL(req.url, "http://x").pathname;
        if (path.startsWith("/api/magic")) return proxy.server.emit("request", req, res);
        if (path === "/api/rack") return res.writeHead(404).end();
        const file = normalize(join(root, path.endsWith("/") ? path + "index.html" : path));
        if (!file.startsWith(root)) return res.writeHead(403).end();
        try {
            const body = await readFile(file);
            res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
        } catch {
            res.writeHead(404).end("not found");
        }
    });
    return { server, proxy };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const port = Number(process.env.PORT || 3000);
    const settings = settingsFromEnv({ ...process.env, ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS || `http://localhost:${port},http://127.0.0.1:${port}` });
    createDevServer(settings).server.listen(port, () => console.log(`dev server on http://localhost:${port} (${settings.mock ? "mock model" : settings.model})`));
}
