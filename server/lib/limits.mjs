// In-memory rate limits and a daily spend cap. The proxy runs as a single replica, so memory is
// enough; a restart resets the counters (the spend cap is per UTC day and conservative anyway).

import { createHash, randomBytes } from "node:crypto";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

// Fixed windows per key: { minute: n, day: n }.
export class RateLimiter {
    constructor({ perMinute, perDay, now = Date.now, maxKeys = 50_000 }) {
        Object.assign(this, { perMinute, perDay, now, maxKeys });
        this.keys = new Map();
    }

    // Returns { ok: true } and counts the hit, or { ok: false, retryAfter } (seconds).
    hit(key) {
        const t = this.now();
        let e = this.keys.get(key);
        if (!e) {
            if (this.keys.size >= this.maxKeys) this.sweep(t);
            e = { m: Math.floor(t / MIN), mc: 0, d: Math.floor(t / DAY), dc: 0 };
            this.keys.set(key, e);
        }
        if (e.m !== Math.floor(t / MIN)) Object.assign(e, { m: Math.floor(t / MIN), mc: 0 });
        if (e.d !== Math.floor(t / DAY)) Object.assign(e, { d: Math.floor(t / DAY), dc: 0 });
        if (e.dc >= this.perDay) return { ok: false, retryAfter: Math.ceil(((e.d + 1) * DAY - t) / 1000), scope: "day" };
        if (e.mc >= this.perMinute) return { ok: false, retryAfter: Math.ceil(((e.m + 1) * MIN - t) / 1000), scope: "minute" };
        e.mc++;
        e.dc++;
        return { ok: true };
    }

    // Whether hit() would refuse for the rest of the day, without counting anything.
    dayLimited(key) {
        const e = this.keys.get(key);
        return !!e && e.d === Math.floor(this.now() / DAY) && e.dc >= this.perDay;
    }

    sweep(t) {
        const d = Math.floor(t / DAY);
        for (const [k, e] of this.keys) if (e.d !== d) this.keys.delete(k);
        // still full: drop the oldest half (Map keeps insertion order)
        if (this.keys.size >= this.maxKeys) {
            let n = Math.floor(this.keys.size / 2);
            for (const k of this.keys.keys()) {
                if (n-- <= 0) break;
                this.keys.delete(k);
            }
        }
    }
}

// Daily spend in USD from token usage. reserve() before a request with its worst case, settle()
// after with what it really cost. Each usage may name its model: `prices` holds per-model prices
// (e.g. a pricier retry model), anything else is charged at `pricePerMTok`.
export class Budget {
    constructor({ dailyUsd, pricePerMTok, prices = {}, now = Date.now }) {
        Object.assign(this, { dailyUsd, price: pricePerMTok, prices, now });
        this.day = Math.floor(now() / DAY);
        this.spent = 0;
        this.reserved = 0;
    }

    roll() {
        const d = Math.floor(this.now() / DAY);
        if (d !== this.day) Object.assign(this, { day: d, spent: 0, reserved: 0 });
    }

    // written: prompt-cache writes, billed at 1.25x the input price (5-minute cache)
    cost({ model, input = 0, written = 0, cached = 0, output = 0 }) {
        const p = (model && this.prices[model]) || this.price;
        return ((input + 1.25 * written) * p.input + cached * p.cached + output * p.output) / 1e6;
    }

    reserve(usd) {
        this.roll();
        if (this.spent + this.reserved + usd > this.dailyUsd) return false;
        this.reserved += usd;
        return true;
    }

    release(usd) {
        this.reserved = Math.max(0, this.reserved - usd);
    }

    add(usage) {
        this.roll();
        this.spent += this.cost(usage);
    }

    status() {
        this.roll();
        return { spentUsd: Math.round(this.spent * 10000) / 10000, dailyUsd: this.dailyUsd };
    }
}

// Visitor IPs are only kept as a salted hash (salt rotates every UTC day, never stored).
export function ipHasher(now = Date.now) {
    let day = -1;
    let salt = null;
    return (ip) => {
        const d = Math.floor(now() / DAY);
        if (d !== day) {
            day = d;
            salt = randomBytes(16);
        }
        return createHash("sha256").update(salt).update(String(ip)).digest("base64url").slice(0, 22);
    };
}
