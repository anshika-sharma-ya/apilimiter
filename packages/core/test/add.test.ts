import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { add, audit } from "../src/index.ts";

const FIXTURES = join(import.meta.dirname, "../../../fixtures");

function copyOf(name: string) {
  const dir = mkdtempSync(join(tmpdir(), "apilimiter-"));
  cpSync(join(FIXTURES, name), dir, { recursive: true });
  return dir;
}

function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => /\.(js|ts)$/.test(f)).map((f) => join(dir, f));
}

for (const name of readdirSync(FIXTURES)) {
  test(`add on ${name}: audit comes back clean, files still parse, second run is a no-op`, () => {
    const dir = copyOf(name);
    try {
      add(dir, { proxies: 1, write: true });
      const left = audit(dir).filter((f) => f.rule !== "unprotected-route" || /login|signup|reset|forgot/.test(f.path!));
      // only routes registered before the limiter (fixture "global-limiter": GET /early) may remain, and they are not auth routes
      assert.deepEqual(left, []);
      for (const f of files(dir)) execFileSync(process.execPath, ["--check", f]);
      assert.deepEqual(add(dir, { proxies: 1 }).edits, []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("dry run writes nothing", () => {
  const dir = copyOf("no-limiter");
  try {
    const before = readFileSync(join(dir, "app.js"), "utf8");
    const { edits } = add(dir);
    assert.ok(edits.length > 0);
    assert.equal(readFileSync(join(dir, "app.js"), "utf8"), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("auth routes get the auth limiter once; already-limited routes are left alone", () => {
  const dir = copyOf("per-route-cjs");
  try {
    add(dir, { write: true });
    const auth = readFileSync(join(dir, "routes/auth.js"), "utf8");
    assert.match(auth, /router\.post\("\/signup", authLimiter, \(req/);
    assert.match(auth, /router\.post\("\/login", loginLimiter, \(req/);
    // the file already has express-rate-limit's `rateLimit`, so ours is renamed
    assert.match(auth, /const \{ rateLimit: apiRateLimit, presets \} = require\("apilimiter-express"\);\r?\nconst authLimiter = apiRateLimit\(/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("imports go before app code even when a require comes after express()", () => {
  const dir = mkdtempSync(join(tmpdir(), "apilimiter-"));
  try {
    writeFileSync(join(dir, "server.js"), 'const express = require("express");\nconst app = express();\nconst cors = require("cors");\napp.post("/login", (req, res) => res.send("ok"));\n');
    add(dir, { write: true });
    const out = readFileSync(join(dir, "server.js"), "utf8");
    assert.ok(out.indexOf('require("apilimiter-express")') < out.indexOf("app.use(rateLimit"));
    assert.ok(out.indexOf("const authLimiter") < out.indexOf('app.post("/login", authLimiter'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--redis wires a shared store; --proxies sets trust proxy; CRLF files stay CRLF", () => {
  const dir = mkdtempSync(join(tmpdir(), "apilimiter-"));
  try {
    writeFileSync(join(dir, "app.ts"), 'import express from "express";\r\nconst app = express();\r\napp.get("/x", (req, res) => res.send("x"));\r\n');
    writeFileSync(join(dir, "package.json"), '{\n    "name": "demo"\n}\n');
    add(dir, { redis: true, proxies: 2, write: true });
    const out = readFileSync(join(dir, "app.ts"), "utf8");
    assert.match(out, /const limiterStore = new RedisStore\(new Redis\(process\.env\.REDIS_URL\)\);/);
    assert.match(out, /app\.set\("trust proxy", 2\);\r\napp\.use\(rateLimit\(\{ \.\.\.presets\.api, store: limiterStore \}\)\);/);
    assert.ok(!/[^\r]\n/.test(out), "every newline is CRLF");
    const pkg = readFileSync(join(dir, "package.json"), "utf8");
    assert.deepEqual(JSON.parse(pkg).dependencies, { "apilimiter-express": "^0.1.0", ioredis: "^5.0.0" });
    assert.match(pkg, /^ {4}"name"/m); // kept 4-space indent
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
