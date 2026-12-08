#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { audit } from "@apilimiter/core";

const USAGE = `Usage: apilimiter audit [path] [--json]

  audit   Find API routes with no rate limit. Exits 1 if any high-risk finding.`;

const { positionals, values } = parseArgs({ allowPositionals: true, options: { json: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
const [command, path = "."] = positionals;

if (values.help || command !== "audit") {
  console.log(USAGE);
  process.exit(values.help ? 0 : 2);
}

const root = resolve(path);
if (!existsSync(root)) {
  console.error(`apilimiter: no such folder: ${root}`);
  process.exit(2);
}

const findings = audit(root);
if (values.json) {
  console.log(JSON.stringify(findings, null, 2));
} else if (findings.length === 0) {
  console.log("No issues found.");
} else {
  for (const f of findings) {
    const where = f.file ? `  ${f.file}:${f.line}` : "";
    console.log(`${f.risk.toUpperCase().padEnd(6)} ${f.message}${where}`);
  }
  const high = findings.filter((f) => f.risk === "high").length;
  console.log(`\n${findings.length} finding(s), ${high} high risk.`);
}
process.exit(findings.some((f) => f.risk === "high") ? 1 : 0);
