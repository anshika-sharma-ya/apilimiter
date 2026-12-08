#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve, join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { audit, add, bench, type BenchResult } from "@apilimiter/core";

const USAGE = `Usage:
  apilimiter audit [path] [--json]
      Find API routes with no rate limit. Exits 1 if any high-risk finding.

  apilimiter add [path] [--preset api|strict] [--proxies <n>] [--redis] [--yes] [--json]
      Add rate limiting: an app-wide limiter plus a strict limiter on login/signup/reset routes.
      Shows the inserted lines; writes only with --yes.
      --proxies  how many proxies/load balancers sit in front of the app (sets 'trust proxy')
      --redis    share limits across processes via REDIS_URL

  apilimiter bench <url> [--duration <sec>] [--connections <n>] [--label <name>] [--allow-remote] [--json]
      Load-test your running app. Saves each run to .apilimiter/bench.json and prints all runs,
      so a "before" (RATELIMIT_DISABLED=1) and "after" run show side by side.
      Local addresses only unless --allow-remote (only for servers you own).`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    json: { type: "boolean" },
    help: { type: "boolean", short: "h" },
    preset: { type: "string" },
    proxies: { type: "string" },
    redis: { type: "boolean" },
    yes: { type: "boolean" },
    duration: { type: "string" },
    connections: { type: "string" },
    label: { type: "string" },
    "allow-remote": { type: "boolean" },
  },
});
const [command, arg] = positionals;

function fail(msg: string): never {
  console.error(`apilimiter: ${msg}`);
  process.exit(2);
}

function intFlag(name: string, v: string | undefined, min: number) {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min) fail(`--${name} must be a whole number >= ${min}`);
  return n;
}

function projectRoot(path = ".") {
  const root = resolve(path);
  if (!existsSync(root)) fail(`no such folder: ${root}`);
  return root;
}

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

if (command === "audit") {
  const findings = audit(projectRoot(arg));
  if (values.json) console.log(JSON.stringify(findings, null, 2));
  else if (!findings.length) console.log("No issues found.");
  else {
    for (const f of findings) console.log(`${f.risk.toUpperCase().padEnd(6)} ${f.message}${f.file ? `  ${f.file}:${f.line}` : ""}`);
    console.log(`\n${findings.length} finding(s), ${findings.filter((f) => f.risk === "high").length} high risk.`);
  }
  process.exit(findings.some((f) => f.risk === "high") ? 1 : 0);
}

if (command === "add") {
  if (values.preset && values.preset !== "api" && values.preset !== "strict") fail("--preset must be api or strict");
  const result = add(projectRoot(arg), {
    preset: values.preset as "api" | "strict" | undefined,
    proxies: intFlag("proxies", values.proxies, 0),
    redis: values.redis,
    write: values.yes,
  });
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else {
    if (!result.edits.length) console.log("Nothing to add: the app-wide limiter and auth-route limits are already in place.");
    for (const e of result.edits) console.log(`${e.file}${e.line ? `:${e.line}` : ""}\n  + ${e.text.replace(/\r?\n/g, "\n  + ")}`);
    for (const w of result.warnings) console.log(`\nNote: ${w}`);
    if (result.edits.length) console.log(values.yes ? "\nWritten. Run your tests, then `npm install`." : "\nDry run. Rerun with --yes to write these changes.");
  }
  process.exit(0);
}

if (command === "bench") {
  if (!arg) fail("bench needs a URL, e.g. apilimiter bench http://localhost:3000/");
  let r: BenchResult;
  try {
    r = await bench(arg, {
      durationSec: intFlag("duration", values.duration, 1),
      connections: intFlag("connections", values.connections, 1),
      label: values.label,
      allowRemote: values["allow-remote"],
    });
  } catch (err) {
    fail((err as Error).message);
  }
  const dir = resolve(".apilimiter");
  const file = join(dir, "bench.json");
  const runs: BenchResult[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  runs.push(r);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify(runs, null, 2));
  if (values.json) console.log(JSON.stringify(r, null, 2));
  else {
    console.table(runs.slice(-5).map((x) => ({
      label: x.label, "req/s": x.requestsPerSec, "p50 ms": x.latencyP50Ms, "p99 ms": x.latencyP99Ms,
      ok: x.ok, "429s": x.limited, errors: x.otherErrors, "blocked %": x.blockedPct,
    })));
    console.log(`Saved to ${file}`);
  }
  process.exit(0);
}

console.log(USAGE);
process.exit(2);
