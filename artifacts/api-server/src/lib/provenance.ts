// Deterministic code-attribution policy. It has no database or provider
// dependency so every rule can be unit-tested. Attribution is computed from a
// line diff between the stored content and the incoming save, never from what
// the client claims.

export type LineAttribution = "user" | "ai" | "pasted";

export interface ProvenanceParts {
  user: number;
  ai: number;
  pasted: number;
}

export interface ProvenanceDelta extends ProvenanceParts {
  addedLines: number;
}

// A save that inserts this many new non-blank lines at once was almost
// certainly pasted, unless the lines match recent AI output.
export const PASTE_LINE_THRESHOLD = 6;

// Characters of learner-written code required after a debt was opened before a
// completed task counts as an unassisted pass.
export const DEBT_CLEAR_CHARS = 40;

export function normalizeLine(line: string): string {
  return line.replace(/\s+/g, " ").trim();
}

// Multiset difference: a line that already existed is not an addition, so
// moving code around does not inflate learner or AI credit.
export function addedLines(previous: string, next: string): string[] {
  const counts = new Map<string, number>();
  for (const raw of previous.replace(/\r\n?/g, "\n").split("\n")) {
    const line = normalizeLine(raw);
    if (!line) continue;
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  const added: string[] = [];
  for (const raw of next.replace(/\r\n?/g, "\n").split("\n")) {
    const line = normalizeLine(raw);
    if (!line) continue;
    const remaining = counts.get(line) ?? 0;
    if (remaining > 0) {
      counts.set(line, remaining - 1);
    } else {
      added.push(line);
    }
  }
  return added;
}

export function attributeDelta(
  previous: string,
  next: string,
  aiLines: Iterable<string>,
  pasteThreshold = PASTE_LINE_THRESHOLD,
): ProvenanceDelta {
  const added = addedLines(previous, next);
  const aiSet = new Set<string>();
  for (const line of aiLines) {
    const normalized = normalizeLine(line);
    if (normalized) aiSet.add(normalized);
  }
  const bulk = added.length >= pasteThreshold;
  const delta: ProvenanceDelta = { user: 0, ai: 0, pasted: 0, addedLines: added.length };
  for (const line of added) {
    if (aiSet.has(line)) {
      delta.ai += line.length;
    } else if (bulk) {
      delta.pasted += line.length;
    } else {
      delta.user += line.length;
    }
  }
  return delta;
}

export interface ProvenanceSummary extends ProvenanceParts {
  ratio: number;
  total: number;
}

// Ratio of assisted characters (AI plus pasted) to all inserted characters.
// The reliance thresholds live in assist-policy; this module stays dependency
// free so it can be tested without a loader.
export function summarizeProvenance(parts: ProvenanceParts): ProvenanceSummary {
  const safe = {
    user: Math.max(0, parts.user),
    ai: Math.max(0, parts.ai),
    pasted: Math.max(0, parts.pasted),
  };
  const total = safe.user + safe.ai + safe.pasted;
  return {
    ...safe,
    ratio: total <= 0 ? 0 : (safe.ai + safe.pasted) / total,
    total,
  };
}

// Debt clears only when the learner has written enough of their own code since
// the debt was opened. Clicking a checkbox alone is not a pass.
export function debtClears(userCharsNow: number, userCharsAtCreation: number): boolean {
  return userCharsNow - userCharsAtCreation >= DEBT_CLEAR_CHARS;
}
