import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASSIST_COSTS,
  DAILY_CAP,
  FREE_HINTS_AT_FLOOR,
  MAX_GENERATION_LINES,
  canGenerate,
  capCodeLines,
  countLines,
  creditsFor,
  dailyAvailable,
  decideCharge,
  enforceGuidanceCaps,
  freeHintAllowed,
  frictionTier,
  grantForAccountAgeDays,
  hasMeaningfulAttempt,
  relianceRatio,
  relianceState,
  solutionCost,
} from "../src/lib/assist-policy.ts";

const starter = "// Your expense tracker starts here.\n// Describe an expense with a name, amount, and category.\n\nconst expenses = [];\n";

function guidance(overrides = {}) {
  return {
    explanation: "Start by listing the expenses you want to track.",
    nextStep: "Create one expense object.",
    concepts: ["Arrays"],
    commonMistakes: [],
    nextTopicsToLearn: [],
    encouragement: "You are close.",
    ...overrides,
  };
}

test("untouched starter scaffold is not an attempt", () => {
  assert.equal(hasMeaningfulAttempt(starter, starter).ok, false);
  assert.equal(hasMeaningfulAttempt(`${starter}\n// just another comment\n`, starter).ok, false);
});

test("a real attempt beyond the starter unlocks solution and generation", () => {
  const attempt = `${starter}\nconst total = expenses.reduce((sum, e) => sum + e.amount, 0);\n`;
  const gate = hasMeaningfulAttempt(attempt, starter);
  assert.equal(gate.ok, true);
  assert.ok(gate.addedChars >= 12);
  assert.equal(gate.message, "");
});

test("an empty starter still requires real code", () => {
  assert.equal(hasMeaningfulAttempt("", "").ok, false);
  assert.equal(hasMeaningfulAttempt("let x = 1;", "").ok, false);
  assert.equal(hasMeaningfulAttempt("const total = 1;", "").ok, true);
});

test("blocked attempt explains what to do", () => {
  const gate = hasMeaningfulAttempt(starter, starter, "the full solution");
  assert.match(gate.message, /Write your own attempt first/);
  assert.match(gate.message, /the full solution/);
});

test("credit costs match the locked defaults", () => {
  assert.equal(ASSIST_COSTS.hint, 1);
  assert.equal(ASSIST_COSTS.explain, 3);
  assert.equal(ASSIST_COSTS.solution, 10);
  assert.equal(creditsFor("generate", 0), 2);
  assert.equal(creditsFor("generate", 10), 2);
  assert.equal(creditsFor("generate", 21), 3);
  assert.equal(creditsFor("generate", 100), 10);
});

test("daily balance never rolls over and never goes negative", () => {
  assert.equal(dailyAvailable({ grant: 100, earned: 0, spent: 30 }), 70);
  assert.equal(dailyAvailable({ grant: 100, earned: 100, spent: 0 }), DAILY_CAP);
  assert.equal(dailyAvailable({ grant: 100, earned: 0, spent: 200 }), 0);
  assert.equal(grantForAccountAgeDays(0), 40);
  assert.equal(grantForAccountAgeDays(1), 100);
});

test("reliance states and friction tiers follow the thresholds", () => {
  assert.equal(relianceState(0.39), "normal");
  assert.equal(relianceState(0.4), "leaning");
  assert.equal(relianceState(0.7), "leaning");
  assert.equal(relianceState(0.71), "dependent");
  assert.equal(frictionTier("normal"), 0);
  assert.equal(frictionTier("leaning", 10), 1);
  assert.equal(frictionTier("dependent", 0), 1);
  assert.equal(frictionTier("dependent", 3), 2);
  assert.equal(frictionTier("dependent", 3, true), 3);
  assert.equal(solutionCost(1), 10);
  assert.equal(solutionCost(2), 20);
  assert.equal(canGenerate(2), true);
  assert.equal(canGenerate(3), false);
});

test("reliance ratio counts AI and pasted characters", () => {
  assert.equal(relianceRatio({ user: 0, ai: 0, pasted: 0 }), 0);
  assert.equal(relianceRatio({ user: 60, ai: 40, pasted: 0 }), 0.4);
  assert.equal(relianceRatio({ user: 0, ai: 0, pasted: 10 }), 1);
});

test("explain and hint responses cannot carry code", () => {
  for (const mode of ["hint", "explain"]) {
    const result = enforceGuidanceCaps(guidance({ codeExample: "const x = 1;" }), mode);
    assert.equal(result.guidance.codeExample, undefined);
    assert.equal(result.violations.length, 1);
  }
});

test("solution keeps code but generate is capped at 15 lines", () => {
  const full = Array.from({ length: 40 }, (_, i) => `const value${i} = ${i};`).join("\n");
  assert.equal(enforceGuidanceCaps(guidance({ codeExample: full }), "solution").guidance.codeExample, full);
  const generated = enforceGuidanceCaps(guidance({ codeExample: full }), "generate");
  assert.ok(countLines(generated.guidance.codeExample) <= MAX_GENERATION_LINES);
  assert.match(generated.guidance.codeExample, /truncated by Sparky guardrail/);
  assert.equal(generated.violations.length, 1);
});

test("over-long fenced blocks in prose are truncated outside solution mode", () => {
  const fence = "```js\n" + Array.from({ length: 8 }, (_, i) => `line${i}();`).join("\n") + "\n```";
  const explained = enforceGuidanceCaps(guidance({ explanation: `Look:\n${fence}` }), "explain");
  assert.equal(countLines(explained.guidance.explanation.split("```")[1].trim()), 5);
  assert.match(explained.violations[0], /truncated 8-line fenced block/);
  const solved = enforceGuidanceCaps(guidance({ explanation: `Look:\n${fence}` }), "solution");
  assert.equal(solved.guidance.explanation, `Look:\n${fence}`);
});

test("line capping is strict about the maximum", () => {
  const capped = capCodeLines("a\nb\nc", 2);
  assert.equal(countLines(capped), 2);
});

test("a funded pool charges the listed price", () => {
  const explain = decideCharge({ mode: "explain", available: 100, freeHintsRemaining: 5 });
  assert.equal(explain.ok, true);
  assert.equal(explain.action, "explain");
  assert.equal(explain.credits, 3);
  const generate = decideCharge({ mode: "generate", available: 2, freeHintsRemaining: 5 });
  assert.equal(generate.ok, true);
  assert.equal(generate.credits, 2);
});

test("an exhausted pool falls back to a free hint before denying", () => {
  const free = decideCharge({ mode: "hint", available: 0, freeHintsRemaining: 1 });
  assert.equal(free.ok, true);
  assert.equal(free.action, "hint_free");
  assert.equal(free.credits, 0);
  assert.equal(freeHintAllowed("hint", 0, 1), true);
  assert.equal(freeHintAllowed("hint", 1, 1), false);
  assert.equal(freeHintAllowed("explain", 0, 5), false);
});

test("free hints do not rescue a paid mode", () => {
  const denied = decideCharge({ mode: "solution", available: 0, freeHintsRemaining: 5 });
  assert.equal(denied.ok, false);
  assert.equal(denied.credits, 0);
  assert.match(denied.message, /full solution costs 10/);
});

test("the denial names the free-hint floor when hints are exhausted", () => {
  const denied = decideCharge({ mode: "hint", available: 0, freeHintsRemaining: 0 });
  assert.equal(denied.ok, false);
  assert.match(denied.message, new RegExp(`All ${FREE_HINTS_AT_FLOOR} free hints`));
});
