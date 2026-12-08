import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { rateLimit } from "apilimiter-express";
import { bench } from "../src/index.ts";

test("refuses non-local targets unless allowRemote", async () => {
  await assert.rejects(bench("http://example.com/"), /not a local address/);
  await assert.rejects(bench("http://10.0.0.5:3000/"), /not a local address/);
  await assert.rejects(bench("file:///etc/passwd"), /only http/);
});

test("end to end: a 50/min limit under 20 connections lets ~50 through and 429s the rest", async () => {
  const limiter = rateLimit({ limit: 50, windowMs: 60_000, key: () => "everyone" });
  const server = createServer((req, res) => limiter(req, res, () => res.end("ok")));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const { port } = server.address() as AddressInfo;
    const r = await bench(`http://127.0.0.1:${port}/`, { durationSec: 1, connections: 20 });
    // 50 burst + refill of ~0.83 tokens/sec over the 1s run
    assert.ok(r.ok >= 50 && r.ok <= 52, `ok=${r.ok}`);
    assert.ok(r.limited > 100, `limited=${r.limited}`);
    assert.equal(r.otherErrors, 0);
    assert.ok(r.blockedPct > 50);
  } finally {
    server.close();
  }
});
