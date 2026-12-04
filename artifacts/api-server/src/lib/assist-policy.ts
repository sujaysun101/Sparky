// Deterministic guardrail policy. This module has no database or provider
// dependency so every rule can be unit-tested without a live environment.
export type AssistMode = "hint" | "explain" | "solution" | "generate";

export const ASSIST_MODES: AssistMode[] = ["hint", "explain", "solution", "generate"];

export function isAssistMode(value: string): value is AssistMode {
  return (ASSIST_MODES as string[]).includes(value);
}

// Credits. Explanations stay cheap; generated code and full solutions cost.
export const ASSIST_COSTS: Record<AssistMode, number> = {
  hint: 1,
  explain: 3,
  solution: 10,
  generate: 2,
};

export const DAILY_GRANT = 100;
export const DAILY_CAP = 150;
export const DAY_ONE_GRANT = 40;
export const FREE_HINTS_AT_FLOOR = 5;

// Hard output caps. These are enforced server-side after the provider returns.
export const MAX_GENERATION_LINES = 15;
export const MAX_EXPLAIN_CODE_LINES = 5;

// Minimum own-code delta before solution or generation unlocks.
export const MIN_ATTEMPT_CHARS = 12;

// Modes that must never run against an untouched starter scaffold.
export const MODES_REQUIRING_ATTEMPT: AssistMode[] = ["solution", "generate"];

export function creditsFor(mode: AssistMode, generatedLines = 0): number {
  if (mode === "generate") return Math.max(2, Math.ceil(Math.max(0, generatedLines) / 10));
  return ASSIST_COSTS[mode];
}

export function grantForAccountAgeDays(ageDays: number): number {
  return ageDays < 1 ? DAY_ONE_GRANT : DAILY_GRANT;
}

export const MODE_LABELS: Record<AssistMode, string> = {
  hint: "A hint",
  explain: "An explanation",
  solution: "The full solution",
  generate: "Code generation",
};

export type ChargeAction = AssistMode | "hint_free";

export interface ChargeDecision {
  ok: boolean;
  action: ChargeAction;
  credits: number;
  message: string;
}

// A free hint is the floor under an exhausted pool, never a discount on a
// full pool. It only applies to hints, so a learner can always get unstuck.
export function freeHintAllowed(mode: AssistMode, available: number, freeHintsRemaining: number): boolean {
  return mode === "hint" && available < creditsFor("hint") && freeHintsRemaining > 0;
}

// One deterministic decision used by the server and covered by unit tests.
export function decideCharge(input: { mode: AssistMode; available: number; freeHintsRemaining: number }): ChargeDecision {
  const cost = creditsFor(input.mode);
  if (input.available >= cost) {
    return { ok: true, action: input.mode, credits: cost, message: "" };
  }
  if (freeHintAllowed(input.mode, input.available, input.freeHintsRemaining)) {
    return { ok: true, action: "hint_free", credits: 0, message: "" };
  }
  const usedFree = input.mode === "hint" ? ` All ${FREE_HINTS_AT_FLOOR} free hints for today are used.` : "";
  return {
    ok: false,
    action: input.mode,
    credits: 0,
    message: `You have ${Math.max(0, input.available)} assist credits left today. ${MODE_LABELS[input.mode]} costs ${cost}.${usedFree} Credits reset at midnight UTC; hints are the cheapest way to keep going.`,
  };
}

// No rollover. A day's pool is the grant plus credits earned today, capped at
// DAILY_CAP, minus what was spent today. Never negative.
export function dailyAvailable(input: { grant: number; earned: number; spent: number }): number {
  const pool = Math.min(DAILY_CAP, Math.max(0, input.grant) + Math.max(0, input.earned));
  return Math.max(0, pool - Math.max(0, input.spent));
}

// Comment-only lines are scaffold noise, not learner effort.
const COMMENT_LINE = /^\s*(\/\/|#|--|\/\*|\*|<!--)/;

export function normalizeForAttempt(code: string): string {
  return code
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter(line => !COMMENT_LINE.test(line))
    .join("\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function codeChars(code: string): number {
  return normalizeForAttempt(code).replace(/\s/g, "").length;
}

export interface AttemptGate {
  ok: boolean;
  message: string;
  codeChars: number;
  addedChars: number;
}

export function hasMeaningfulAttempt(code: string, starter: string, label = "the full solution and code generation"): AttemptGate {
  const current = codeChars(code);
  const baseline = codeChars(starter);
  const addedChars = current - baseline;
  const changed = normalizeForAttempt(code) !== normalizeForAttempt(starter);
  const ok = changed && current >= MIN_ATTEMPT_CHARS && addedChars >= MIN_ATTEMPT_CHARS;
  return {
    ok,
    codeChars: current,
    addedChars,
    message: ok
      ? ""
      : `Write your own attempt first. Add at least ${MIN_ATTEMPT_CHARS} characters of your own code beyond the starter scaffold before asking for ${label}.`,
  };
}

export function countLines(code: string): number {
  if (!code) return 0;
  return code.replace(/\n$/, "").split("\n").length;
}

export function capCodeLines(code: string, maxLines: number): string {
  const normalized = code.replace(/\r\n?/g, "\n");
  const lines = normalized.replace(/\n$/, "").split("\n");
  if (lines.length <= maxLines) return normalized;
  const keep = Math.max(1, maxLines - 1);
  return `${lines.slice(0, keep).join("\n")}\n// truncated by Sparky guardrail (max ${maxLines} lines)`;
}

export interface GuidanceLike {
  explanation: string;
  nextStep: string;
  codeExample?: string;
  concepts: string[];
  commonMistakes: string[];
  nextTopicsToLearn: string[];
  encouragement: string;
}

const FENCE_PATTERN = /```[^\n]*\n([\s\S]*?)```/g;

function truncateLongFences(text: string, maxLines: number, violations: string[], field: string): string {
  return text.replace(FENCE_PATTERN, (full, body: string) => {
    const lines = countLines(body);
    if (lines <= maxLines) return full;
    violations.push(`truncated ${lines}-line fenced block in ${field} to ${maxLines} lines`);
    const kept = body.replace(/\n$/, "").split("\n").slice(0, maxLines).join("\n");
    return `\`\`\`\n${kept}\n\`\`\``;
  });
}

// A failed post-check truncates; it never passes an over-cap response through.
export function enforceGuidanceCaps<T extends GuidanceLike>(guidance: T, mode: AssistMode): { guidance: T; violations: string[] } {
  const violations: string[] = [];
  const next = { ...guidance } as GuidanceLike & T;

  if (next.codeExample) {
    if (mode === "hint" || mode === "explain") {
      violations.push(`removed ${countLines(next.codeExample)}-line codeExample from ${mode} response`);
      next.codeExample = undefined;
    } else if (mode === "generate" && countLines(next.codeExample) > MAX_GENERATION_LINES) {
      violations.push(`truncated generated code from ${countLines(next.codeExample)} to ${MAX_GENERATION_LINES} lines`);
      next.codeExample = capCodeLines(next.codeExample, MAX_GENERATION_LINES);
    }
  }

  if (mode !== "solution") {
    for (const field of ["explanation", "nextStep", "encouragement"] as const) {
      const value = next[field];
      if (typeof value !== "string") continue;
      next[field] = truncateLongFences(value, MAX_EXPLAIN_CODE_LINES, violations, field) as typeof next[typeof field];
    }
  }

  return { guidance: next as T, violations };
}

export type RelianceState = "normal" | "leaning" | "dependent";

export function relianceState(ratio: number): RelianceState {
  if (ratio > 0.7) return "dependent";
  if (ratio >= 0.4) return "leaning";
  return "normal";
}

export function relianceRatio(parts: { user: number; ai: number; pasted: number }): number {
  const total = Math.max(0, parts.user) + Math.max(0, parts.ai) + Math.max(0, parts.pasted);
  if (total <= 0) return 0;
  return (Math.max(0, parts.ai) + Math.max(0, parts.pasted)) / total;
}

export type FrictionTier = 0 | 1 | 2 | 3;

export function frictionTier(state: RelianceState, dependentDays = 0, worsening = false): FrictionTier {
  if (state === "normal") return 0;
  if (state === "leaning") return 1;
  if (dependentDays >= 3 && worsening) return 3;
  if (dependentDays >= 3) return 2;
  return 1;
}

export function solutionCost(tier: FrictionTier): number {
  return tier >= 2 ? 20 : ASSIST_COSTS.solution;
}

export function canGenerate(tier: FrictionTier): boolean {
  return tier < 3;
}

export function tierExplanation(tier: FrictionTier): string {
  if (tier === 0) return "Help is running at the normal rate.";
  if (tier === 1) return "Recent problems were mostly AI-written. Explain each assisted change back before moving on.";
  if (tier === 2) return "Recent problems were mostly AI-written for several days. Solutions cost double until you solve 3 problems unassisted.";
  return "Recent problems were mostly AI-written and getting worse. Code generation is paused for 24 hours. Hints and explanations stay on.";
}
