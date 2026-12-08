import { test } from "node:test";
import assert from "node:assert/strict";
import { rateLimit, MemoryStore, RedisStore, type Store } from "../src/index.ts";

function fakeRes() {
  const headers: Record<string, string> = {};
  return {
    statusCode: 200,
    headers,
    body: "",
    setHeader(k: string, v: string) { headers[k] = v; },
    end(b = "") { this.body = b; },
  };
}

async function hit(mw: ReturnType<typeof rateLimit>, ip = "1.1.1.1") {
  const res = fakeRes();
  let passed = false;
  await mw({ ip }, res, () => { passed = true; });
  return { res, passed };
}

async function concurrencyCheck(store: Store, key: string) {
  const results = await Promise.all(Array.from({ length: 500 }, () => store.take(key, 100, 60_000)));
  return results.filter((r) => r.allowed).length;
}

test("500 concurrent requests, limit 100 -> exactly 100 allowed (memory)", async () => {
  assert.equal(await concurrencyCheck(new MemoryStore(), "k"), 100);
});

test("blocks with 429 and rate-limit headers once the limit is used", async () => {
  const mw = rateLimit({ limit: 2, windowMs: 60_000 });
  assert.equal((await hit(mw)).passed, true);
  const second = await hit(mw);
  assert.equal(second.passed, true);
  assert.equal(second.res.headers["RateLimit-Remaining"], "0");
  const third = await hit(mw);
  assert.equal(third.passed, false);
  assert.equal(third.res.statusCode, 429);
  assert.equal(third.res.headers["Retry-After"], "30");
  // a different client has its own bucket
  assert.equal((await hit(mw, "2.2.2.2")).passed, true);
});

test("two limiters on one shared store keep separate counts", async () => {
  const store = new MemoryStore();
  const appWide = rateLimit({ limit: 100, windowMs: 60_000, store });
  const auth = rateLimit({ limit: 2, windowMs: 60_000, store });
  for (let i = 0; i < 10; i++) await hit(appWide); // normal browsing
  assert.equal((await hit(auth)).passed, true); // login budget untouched
  assert.equal((await hit(auth)).passed, true);
  assert.equal((await hit(auth)).passed, false);
  assert.equal((await hit(appWide)).passed, true);
});

test("tokens refill over time", async () => {
  const store = new MemoryStore();
  await store.take("r", 1, 50);
  assert.equal((await store.take("r", 1, 50)).allowed, false);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal((await store.take("r", 1, 50)).allowed, true);
});

test("store down: allow / deny / memory", async () => {
  const broken: Store = { take: async () => { throw new Error("redis down"); } };
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal((await hit(rateLimit({ limit: 1, windowMs: 60_000, store: broken, onStoreError: "allow" }))).passed, true);
    const denied = await hit(rateLimit({ limit: 1, windowMs: 60_000, store: broken, onStoreError: "deny" }));
    assert.equal(denied.passed, false);
    assert.equal(denied.res.statusCode, 503);
    // auth preset behaviour: still limited, by an in-memory fallback
    const mem = rateLimit({ limit: 1, windowMs: 60_000, store: broken, onStoreError: "memory" });
    assert.equal((await hit(mem)).passed, true);
    assert.equal((await hit(mem)).res.statusCode, 429);
  } finally {
    console.warn = warn;
  }
});

test("rejects nonsense limits", () => {
  assert.throws(() => rateLimit({ limit: 0, windowMs: 1000 }));
});

// Needs a real Redis: REDIS_URL=redis://localhost:6379 npm test
test("500 concurrent requests, limit 100 -> exactly 100 allowed (Redis)", { skip: !process.env.REDIS_URL && "set REDIS_URL to run" }, async () => {
  const { Redis } = await import("ioredis");
  const client = new Redis(process.env.REDIS_URL!);
  const key = `test-${Date.now()}`;
  try {
    assert.equal(await concurrencyCheck(new RedisStore(client), key), 100);
  } finally {
    client.disconnect();
  }
});
