import type { PoolClient } from "@workspace/db";
import { HttpError, query, transaction, uid } from "./store";
import { logger } from "./logger";
import {
  ASSIST_COSTS,
  FREE_HINTS_AT_FLOOR,
  decideCharge,
  type AssistMode,
} from "./assist-policy";
import { demoGuestUnlimited, grantForPlan, isBootstrapAdminEmail, normalizePlan, planFor, type PlanId } from "./roles";

// Accounting is per identity, not per workspace: signing out of a workspace
// must not reset a daily budget. A guest session or a signed-in user is the
// scope, and the scope id never comes from the request body.
export type AssistScope = { kind: "guest" | "user"; id: string };

export interface AssistStatus {
  scopeKind: "guest" | "user";
  plan: PlanId;
  unlimited: boolean;
  grant: number;
  earned: number;
  spent: number;
  available: number;
  dailyCap: number;
  freeHintsRemaining: number;
  freeHintsPerDay: number;
  costs: Record<AssistMode, number>;
}

function isMissingTable(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "42P01";
}

async function rows<T>(client: PoolClient | null, text: string, values: unknown[]): Promise<T[]> {
  const result = client ? await client.query(text, values) : await query(text, values);
  return result.rows as T[];
}

// Balance is derived from the append-only ledger every time. No mutable total
// exists that could drift, and the client can never assert its own balance.
export async function assistStatus(scope: AssistScope, client: PoolClient | null = null): Promise<AssistStatus> {
  try {
    const account = scope.kind === "user"
      ? (await rows<{ created_at: Date; plan: string | null; role: string | null; email: string | null }>(
          client,
          "SELECT created_at, plan, role, email FROM app_users WHERE id=$1",
          [scope.id],
        ))[0]
      : (await rows<{ created_at: Date; plan: null; role: null; email: null }>(
          client,
          "SELECT created_at, NULL::text AS plan, NULL::text AS role, NULL::text AS email FROM guest_sessions WHERE id=$1",
          [scope.id],
        ))[0];
    const ageDays = account ? (Date.now() - new Date(account.created_at).getTime()) / 86400000 : 0;
    const planId = normalizePlan(account?.plan ?? null);
    const plan = planFor(planId);
    const grant = grantForPlan(planId, ageDays);
    // Operator and demo accounts never run out of assist credits. The ledger
    // still records every use so usage reporting stays truthful. The guest case
    // only applies to the local preview, never to a signed-in deployment.
    const unlimited = scope.kind === "user"
      ? Boolean(account?.role === "admin" || isBootstrapAdminEmail(account?.email))
      : demoGuestUnlimited();    const totals = (await rows<{ earned: number; net_spent: number; free_hints: number }>(
      client,
      `SELECT
         COALESCE(SUM(credits) FILTER (WHERE action='earn'), 0)::int AS earned,
         COALESCE(SUM(credits) FILTER (WHERE action IN ('hint','explain','solution','generate','refund')), 0)::int AS net_spent,
         COUNT(*) FILTER (WHERE action='hint_free')::int AS free_hints
       FROM assist_ledger
       WHERE scope_kind=$1 AND scope_id=$2 AND created_at >= (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')`,
      [scope.kind, scope.id],
    ))[0];
    const earned = Math.max(0, totals?.earned ?? 0);
    const spent = Math.max(0, totals?.net_spent ?? 0);
    const freeHintsUsed = Math.max(0, totals?.free_hints ?? 0);
    const pool = Math.min(plan.dailyCap, grant + earned);
    return {
      scopeKind: scope.kind,
      plan: planId,
      unlimited,
      grant,
      earned,
      spent,
      available: unlimited ? plan.dailyCap : Math.max(0, pool - spent),
      dailyCap: plan.dailyCap,
      freeHintsRemaining: Math.max(0, FREE_HINTS_AT_FLOOR - freeHintsUsed),
      freeHintsPerDay: FREE_HINTS_AT_FLOOR,
      costs: { ...ASSIST_COSTS },
    };
  } catch (err) {
    if (isMissingTable(err)) {
      throw new HttpError(503, "Assist accounting is not initialized on this database yet. Run the schema push before sending tutor requests.");
    }
    throw err;
  }
}

export interface Reservation {
  action: string;
  credits: number;
  status: AssistStatus;
}

// Reserve at enqueue, inside the same transaction that creates the run. A
// denial rolls the whole transaction back, so a refused request creates no run.
export async function reserveAssist(client: PoolClient, input: {
  scope: AssistScope;
  runId: string;
  attempt: number;
  mode: AssistMode;
}): Promise<Reservation> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`assist:${input.scope.kind}:${input.scope.id}`]);
  const before = await assistStatus(input.scope, client);
  const decided = before.unlimited
    ? { ok: true as const, action: "admin_free", credits: 0 }
    : decideCharge({
        mode: input.mode,
        available: before.available,
        freeHintsRemaining: before.freeHintsRemaining,
      });
  if (!decided.ok) throw new HttpError(402, decided.message);
  const decision = decided;

  // The unique key makes a replayed attempt harmless: it never charges twice.
  await client.query(
    `INSERT INTO assist_ledger (id,scope_kind,scope_id,run_id,attempt,action,credits,metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (scope_kind,scope_id,run_id,attempt,action) WHERE run_id IS NOT NULL DO NOTHING`,
    [
      uid(),
      input.scope.kind,
      input.scope.id,
      input.runId,
      input.attempt,
      decision.action,
      decision.credits,
      JSON.stringify({
        mode: input.mode,
        unlimited: before.unlimited,
        availableBefore: before.available,
        availableAfter: Math.max(0, before.available - decision.credits),
      }),
    ],
  );

  return {
    action: decision.action,
    credits: decision.credits,
    status: await assistStatus(input.scope, client),
  };
}

// A terminal failure returns the credits for that attempt. Completed runs are
// never refunded, even if a later step throws, because the answer was delivered.
export async function refundAssist(runId: string, attempt: number): Promise<void> {
  try {
    await transaction(async c => {
      const run = (await c.query("SELECT status FROM runs WHERE id=$1", [runId])).rows[0];
      if (!run || run.status === "completed") return;
      const charge = (await c.query(
        `SELECT scope_kind,scope_id,action,credits FROM assist_ledger
         WHERE run_id=$1 AND attempt=$2 AND action IN ('hint','explain','solution','generate') AND credits>0
         ORDER BY created_at DESC LIMIT 1`,
        [runId, attempt],
      )).rows[0];
      if (!charge) return;
      await c.query(
        `INSERT INTO assist_ledger (id,scope_kind,scope_id,run_id,attempt,action,credits,metadata)
         VALUES ($1,$2,$3,$4,$5,'refund',$6,$7) ON CONFLICT DO NOTHING`,
        [
          uid(),
          charge.scope_kind,
          charge.scope_id,
          runId,
          attempt,
          -charge.credits,
          JSON.stringify({ refundedAction: charge.action, originalCredits: charge.credits }),
        ],
      );
    });
  } catch (err) {
    if (!isMissingTable(err)) logger.warn({ err, runId, attempt }, "Unable to refund assist credits for a failed run");
  }
}
