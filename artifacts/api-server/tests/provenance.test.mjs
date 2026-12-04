import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addedLines,
  attributeDelta,
  debtClears,
  normalizeLine,
  summarizeProvenance,
  DEBT_CLEAR_CHARS,
} from "../src/lib/provenance.ts";

test("lines normalize whitespace and indentation", () => {
  assert.equal(normalizeLine("  const   x = 1;  "), "const x = 1;");
});

test("unchanged and reordered lines are not additions", () => {
  const previous = "const a = 1;\nconst b = 2;\n";
  assert.deepEqual(addedLines(previous, "const b = 2;\nconst a = 1;\n"), []);
});

test("a genuine addition is found once", () => {
  assert.deepEqual(addedLines("const a = 1;\n", "const a = 1;\nconst b = 2;\n"), ["const b = 2;"]);
});

test("a small typed edit is attributed to the learner", () => {
  const delta = attributeDelta("const a = 1;\n", "const a = 1;\nconst b = 2;\n", []);
  assert.equal(delta.user, "const b = 2;".length);
  assert.equal(delta.ai, 0);
  assert.equal(delta.pasted, 0);
});

test("a line matching recent AI output is attributed to AI", () => {
  const ai = ["function total(items) {", "  return items.reduce((s, i) => s + i.amount, 0);", "}"];
  const next = ["function total(items) {", "  return items.reduce((s, i) => s + i.amount, 0);", "}"].join("\n");
  const delta = attributeDelta("", next, ai);
  assert.ok(delta.ai > 0);
  assert.equal(delta.user, 0);
  assert.equal(delta.pasted, 0);
});

test("a bulk non-AI insert is treated as pasted, not typed", () => {
  const pasted = ["a();", "b();", "c();", "d();", "e();", "f();", "g();"].join("\n");
  const delta = attributeDelta("", pasted, []);
  assert.ok(delta.pasted > 0);
  assert.equal(delta.user, 0);
  assert.equal(delta.ai, 0);
});

test("AI lines inside a bulk paste still count as AI", () => {
  const ai = ["a();", "b();"];
  const pasted = ["a();", "b();", "c();", "d();", "e();", "f();"].join("\n");
  const delta = attributeDelta("", pasted, ai);
  assert.ok(delta.ai > 0);
  assert.ok(delta.pasted > 0);
  assert.equal(delta.user, 0);
});

test("summary reports a heavy assisted share", () => {
  const summary = summarizeProvenance({ user: 10, ai: 60, pasted: 30 });
  assert.equal(summary.total, 100);
  assert.equal(summary.ratio, 0.9);
});

test("summary reports a balanced share", () => {
  const summary = summarizeProvenance({ user: 90, ai: 10, pasted: 0 });
  assert.equal(summary.ratio, 0.1);
});

test("empty provenance is zero, never a division error", () => {
  const summary = summarizeProvenance({ user: 0, ai: 0, pasted: 0 });
  assert.equal(summary.ratio, 0);
  assert.equal(summary.total, 0);
});

test("debt clears only after enough learner-written code", () => {
  assert.equal(debtClears(DEBT_CLEAR_CHARS - 1, 0), false);
  assert.equal(debtClears(DEBT_CLEAR_CHARS, 0), true);
  assert.equal(debtClears(100, 80), false);
  assert.equal(debtClears(100 + DEBT_CLEAR_CHARS, 100), true);
});
