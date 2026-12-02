// Local development: serves src/ and mounts the proxy at /api/claude on the same origin, the way
// the ingress does in production. `CLAUDE_MOCK=1 node server/dev.mjs` needs no API key.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createProxy, settingsFromEnv } from "./claude-proxy.mjs";

const ROOT = fileURLToPath(new URL("../src/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".webmanifest": "application/manifest+json" };

export function createDevServer(settings, opts) {
    const proxy = createProxy(settings, opts);
    const server = http.createServer(async (req, res) => {
        const path = new URL(req.url, "http://x").pathname;
        if (path.startsWith("/api/claude")) return proxy.server.emit("request", req, res);
        if (path === "/api/rack") return res.writeHead(404).end();
        const file = normalize(join(ROOT, path.endsWith("/") ? path + "index.html" : path));
        if (!file.startsWith(ROOT)) return res.writeHead(403).end();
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
