import test from "node:test";
import assert from "node:assert/strict";
import { RateLimiter, Budget, ipHasher } from "../server/lib/limits.mjs";

test("rate limiter: per minute and per day, per key", () => {
    let t = Date.UTC(2026, 0, 1, 12, 0, 0);
    const rl = new RateLimiter({ perMinute: 2, perDay: 3, now: () => t });
    assert.ok(rl.hit("a").ok);
    assert.ok(rl.hit("a").ok);
    const r = rl.hit("a");
    assert.equal(r.ok, false);
    assert.equal(r.scope, "minute");
    assert.ok(r.retryAfter > 0 && r.retryAfter <= 60);
    assert.ok(rl.hit("b").ok, "other keys unaffected");
    t += 60_000;
    assert.ok(rl.hit("a").ok);
    t += 60_000;
    const d = rl.hit("a");
    assert.equal(d.scope, "day");
    t += 24 * 3600_000;
    assert.ok(rl.hit("a").ok);
});

test("rate limiter: memory stays bounded", () => {
    const rl = new RateLimiter({ perMinute: 1, perDay: 1, maxKeys: 100 });
    for (let i = 0; i < 1000; i++) rl.hit("k" + i);
    assert.ok(rl.keys.size <= 100);
});

test("budget: reserve worst case, settle real usage, reset per UTC day", () => {
    let t = Date.UTC(2026, 0, 1, 1);
    const b = new Budget({ dailyUsd: 0.01, pricePerMTok: { input: 1, cached: 0.1, output: 5 }, now: () => t });
    assert.equal(b.cost({ input: 1e6 }), 1);
    assert.equal(b.cost({ output: 1e6, cached: 1e6 }), 5.1);
    assert.ok(b.reserve(0.006));
    assert.equal(b.reserve(0.006), false, "reservations count");
    b.release(0.006);
    b.add({ input: 9000 });
    assert.equal(b.reserve(0.002), false, "spent counts");
    assert.ok(b.reserve(0.0009));
    t += 24 * 3600_000;
    assert.ok(b.reserve(0.009));
    assert.equal(b.status().spentUsd, 0);
});

test("ip hasher: stable within a day, unlinkable across days, no raw IP", () => {
    let t = Date.UTC(2026, 0, 1);
    const h = ipHasher(() => t);
    const a = h("203.0.113.7");
    assert.equal(h("203.0.113.7"), a);
    assert.notEqual(h("203.0.113.8"), a);
    assert.ok(!a.includes("203"));
    t += 24 * 3600_000;
    assert.notEqual(h("203.0.113.7"), a);
});

test("budget: per-model prices and cache writes at 1.25x input", () => {
    const b = new Budget({ dailyUsd: 1, pricePerMTok: { input: 0.1, cached: 0.01, output: 0.5 }, prices: { big: { input: 2, cached: 0.1, output: 10 } } });
    assert.equal(b.cost({ input: 1e6 }), 0.1);
    assert.equal(b.cost({ model: "big", input: 1e6 }), 2);
    assert.equal(b.cost({ model: "big", written: 1e6 }), 2.5);
    assert.equal(b.cost({ model: "other", output: 1e6 }), 0.5, "unknown models fall back to the default price");
});
