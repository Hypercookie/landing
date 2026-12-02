// Playwright from the project (if installed) or from the machine's global install.
import { createRequire } from "node:module";
let pw;
try {
    pw = await import("playwright");
} catch {
    pw = createRequire(import.meta.url)("playwright");
}
export const chromium = pw.chromium ?? pw.default.chromium;
export const devices = pw.devices ?? pw.default.devices;
