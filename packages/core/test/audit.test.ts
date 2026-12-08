import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { audit, type Finding } from "../src/index.ts";

const FIXTURES = join(import.meta.dirname, "../../../fixtures");
const id = (f: Finding) => (f.method ? `${f.rule} ${f.method} ${f.path}` : f.rule);

let found = 0, expectedTotal = 0, correct = 0;

for (const name of readdirSync(FIXTURES)) {
  test(`fixture: ${name}`, () => {
    const expected: string[] = JSON.parse(readFileSync(join(FIXTURES, name, "expected.json"), "utf8"));
    const actual = audit(join(FIXTURES, name)).map(id);
    found += actual.length;
    expectedTotal += expected.length;
    correct += actual.filter((a) => expected.includes(a)).length;
    assert.deepEqual([...actual].sort(), [...expected].sort());
  });
}

test("recall / precision across fixtures", () => {
  const recall = correct / expectedTotal, precision = correct / found;
  console.log(`audit on fixtures: recall ${(recall * 100).toFixed(0)}%, precision ${(precision * 100).toFixed(0)}% (${correct}/${expectedTotal} planted issues)`);
  assert.ok(recall >= 0.9 && precision >= 0.9);
});

test("auth routes are high risk, reads are low", () => {
  const f = audit(join(FIXTURES, "no-limiter"));
  assert.equal(f.find((x) => x.path === "/login")?.risk, "high");
  assert.equal(f.find((x) => x.path === "/users")?.risk, "low");
  assert.equal(f.find((x) => x.method === "DELETE")?.risk, "medium");
  assert.equal(f[0].risk, "high"); // sorted most severe first
});
