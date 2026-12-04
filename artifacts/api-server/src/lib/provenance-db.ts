import type { PoolClient } from "@workspace/db";
import { decryptJson } from "./crypto";
import { query, uid } from "./store";
import { logger } from "./logger";
import { attributeDelta, summarizeProvenance, DEBT_CLEAR_CHARS, type ProvenanceDelta, type ProvenanceSummary } from "./provenance";
import { relianceState, type RelianceState } from "./assist-policy";
import type { AssistScope } from "./assist";

const AI_LINE_LOOKBACK_DAYS = 7;
const AI_MESSAGE_LIMIT = 50;

function isMissingTable(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "42P01";
}

async function rows<T>(client: PoolClient | null, text: string, values: unknown[]): Promise<T[]> {
  const result = client ? await client.query(text, values) : await query(text, values);
  return result.rows as T[];
}

interface GuidanceLike {
  codeExample?: unknown;
}

// Only code that the tutor actually returned counts as AI lines. Hint and
// explain responses have their codeExample stripped by the output caps, so any
// codeExample that survives belongs to a solution or generation.
export async function loadAiCodeLines(projectId: string, client: PoolClient | null = null): Promise<string[]> {
  try {
    const messages = await rows<{ guidance: unknown }>(
      client,
      `SELECT guidance FROM tutor_messages
       WHERE project_id=$1 AND role='assistant' AND guidance IS NOT NULL
         AND created_at >= now() - ($2 || ' days')::interval
       ORDER BY created_at DESC LIMIT $3`,
      [projectId, AI_LINE_LOOKBACK_DAYS, AI_MESSAGE_LIMIT],
    );
    const lines: string[] = [];
    for (const message of messages) {
      const guidance = decryptJson<GuidanceLike>(message.guidance);
      const code = guidance?.codeExample;
      if (typeof code === "string" && code.trim()) lines.push(...code.split("\n"));
    }
    return lines;
  } catch (err) {
    if (!isMissingTable(err)) logger.warn({ err, projectId }, "Unable to load AI code lines for attribution");
    return [];
  }
}

// Called inside the file-save transaction so the diff and the stored content
// commit together. A missing provenance table fails open: saving a file must
// never depend on a guardrail table existing yet.
export async function recordProvenance(
  client: PoolClient,
  projectId: string,
  previous: string,
  next: string,
): Promise<ProvenanceDelta | null> {
  try {
    const hasTable = (await client.query("SELECT to_regclass('code_provenance') IS NOT NULL AS ok")).rows[0]?.ok;
    if (!hasTable) return null;
    const aiLines = await loadAiCodeLines(projectId, client);
    const delta = attributeDelta(previous, next, aiLines);
    if (delta.addedLines === 0) return delta;
    await client.query(
      `INSERT INTO code_provenance (project_id,user_chars,ai_chars,pasted_chars,last_user_save_at,updated_at)
       VALUES ($1,$2,$3,$4,CASE WHEN $2>0 THEN now() ELSE NULL END,now())
       ON CONFLICT (project_id) DO UPDATE SET
         user_chars=code_provenance.user_chars+EXCLUDED.user_chars,
         ai_chars=code_provenance.ai_chars+EXCLUDED.ai_chars,
         pasted_chars=code_provenance.pasted_chars+EXCLUDED.pasted_chars,
         last_user_save_at=COALESCE(EXCLUDED.last_user_save_at,code_provenance.last_user_save_at),
         updated_at=now()`,
      [projectId, delta.user, delta.ai, delta.pasted],
    );
    return delta;
  } catch (err) {
    if (!isMissingTable(err)) logger.warn({ err, projectId }, "Unable to record code provenance");
    return null;
  }
}

export interface ProjectProvenance extends ProvenanceSummary {
  state: RelianceState;
  openDebt: number;
}

export async function projectProvenance(projectId: string): Promise<ProjectProvenance> {
  let parts = { user: 0, ai: 0, pasted: 0 };
  let openDebt = 0;
  try {
    const row = (await query(
      "SELECT user_chars,ai_chars,pasted_chars FROM code_provenance WHERE project_id=$1",
      [projectId],
    )).rows[0];
    if (row) parts = { user: row.user_chars, ai: row.ai_chars, pasted: row.pasted_chars };
  } catch (err) {
    if (!isMissingTable(err)) logger.warn({ err, projectId }, "Unable to read code provenance");
  }
  try {
    const row = (await query(
      "SELECT count(*)::int AS n FROM assisted_debt WHERE project_id=$1 AND resolved_at IS NULL",
      [projectId],
    )).rows[0];
    openDebt = row?.n ?? 0;
  } catch (err) {
    if (!isMissingTable(err)) logger.warn({ err, projectId }, "Unable to read assisted debt");
  }
  const summary = summarizeProvenance(parts);
  return { ...summary, state: relianceState(summary.ratio), openDebt };
}

// Opening debt is part of the run's success transaction: if the answer is
// delivered, the debt exists in the same commit.
export async function openAssistedDebt(client: PoolClient, input: {
  scope: AssistScope;
  projectId: string;
  runId: string;
  taskId: string | null;
  reason: string;
}): Promise<number> {
  try {
    const hasDebt = (await client.query("SELECT to_regclass('assisted_debt') IS NOT NULL AS ok")).rows[0]?.ok;
    if (!hasDebt) return 0;
    let conceptIds: string[] = [];
    if (input.taskId) {
      const hasLinks = (await client.query("SELECT to_regclass('task_concepts') IS NOT NULL AS ok")).rows[0]?.ok;
      if (hasLinks) {
        conceptIds = (await client.query(
          "SELECT concept_id FROM task_concepts WHERE task_id=$1",
          [input.taskId],
        )).rows.map(row => row.concept_id as string);
      }
    }
    const hasProv = (await client.query("SELECT to_regclass('code_provenance') IS NOT NULL AS ok")).rows[0]?.ok;
    const userChars = hasProv
      ? ((await client.query("SELECT user_chars FROM code_provenance WHERE project_id=$1", [input.projectId])).rows[0]?.user_chars ?? 0)
      : 0;
    const targets: (string | null)[] = conceptIds.length ? conceptIds : [null];
    for (const conceptId of targets) {
      await client.query(
        `INSERT INTO assisted_debt (id,scope_kind,scope_id,project_id,concept_id,run_id,reason,user_chars_at_creation)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [uid(), input.scope.kind, input.scope.id, input.projectId, conceptId, input.runId, input.reason, userChars],
      );
    }
    return targets.length;
  } catch (err) {
    if (!isMissingTable(err)) logger.warn({ err, projectId: input.projectId }, "Unable to open assisted debt");
    return 0;
  }
}

// A completed task clears debt for its concepts only when the learner has
// written enough of their own code since the debt opened.
export async function resolveAssistedDebt(client: PoolClient, projectId: string, taskId: string): Promise<number> {
  try {
    const hasDebt = (await client.query("SELECT to_regclass('assisted_debt') IS NOT NULL AS ok")).rows[0]?.ok;
    if (!hasDebt) return 0;
    const hasProv = (await client.query("SELECT to_regclass('code_provenance') IS NOT NULL AS ok")).rows[0]?.ok;
    const userChars = hasProv
      ? ((await client.query("SELECT user_chars FROM code_provenance WHERE project_id=$1", [projectId])).rows[0]?.user_chars ?? 0)
      : 0;
    const hasLinks = (await client.query("SELECT to_regclass('task_concepts') IS NOT NULL AS ok")).rows[0]?.ok;
    const conceptFilter = hasLinks
      ? "AND (d.concept_id IS NULL OR d.concept_id IN (SELECT concept_id FROM task_concepts WHERE task_id=$2))"
      : "AND d.concept_id IS NULL";
    const result = await client.query(
      `UPDATE assisted_debt d SET resolved_at=now()
       WHERE d.project_id=$1 AND d.resolved_at IS NULL ${conceptFilter}
         AND $3 - d.user_chars_at_creation >= $4`,
      [projectId, taskId, userChars, DEBT_CLEAR_CHARS],
    );
    return result.rowCount ?? 0;
  } catch (err) {
    if (!isMissingTable(err)) logger.warn({ err, projectId }, "Unable to resolve assisted debt");
    return 0;
  }
}
