import type { PoolClient } from "@workspace/db";
import { clerkClient } from "@clerk/express";
import { query } from "./store";
import { logger } from "./logger";
import { assistStatus, type AssistStatus } from "./assist";
import {
  normalizePlan,
  normalizeRole,
  planFor,
  resolveRole,
  type AccountRole,
  type Plan,
  type PlanId,
} from "./roles";

export interface ClerkIdentity {
  email: string | null;
  metadataRole: AccountRole | null;
}

export interface Account {
  id: string;
  email: string | null;
  role: AccountRole;
  plan: PlanId;
  createdAt: string;
}

const IDENTITY_TTL_MS = 5 * 60_000;
const identityCache = new Map<string, { value: ClerkIdentity; expiresAt: number }>();

// Clerk is the identity provider; the database is the authorization source of
// truth. Email and metadata are read once and cached briefly so role checks do
// not call Clerk on every request.
export async function clerkIdentity(userId: string): Promise<ClerkIdentity> {
  const cached = identityCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  let value: ClerkIdentity = { email: null, metadataRole: null };
  try {
    const user = await clerkClient.users.getUser(userId);
    const primary = user.emailAddresses?.find(e => e.id === user.primaryEmailAddressId) ?? user.emailAddresses?.[0];
    const priv = (user.privateMetadata as Record<string, unknown> | undefined)?.role;
    const pub = (user.publicMetadata as Record<string, unknown> | undefined)?.role;
    value = {
      email: primary?.emailAddress ?? null,
      metadataRole: priv === "admin" || pub === "admin" ? "admin" : null,
    };
  } catch (err) {
    logger.warn({ err, userId }, "Unable to read Clerk identity; using stored account");
  }
  identityCache.set(userId, { value, expiresAt: Date.now() + IDENTITY_TTL_MS });
  return value;
}

// Creates the account row on first sight, stores the email, and promotes the
// bootstrap email or a Clerk admin to the admin role. It never demotes.
export async function ensureAccount(userId: string, identity: ClerkIdentity): Promise<Account> {
  const role = resolveRole(identity.metadataRole, identity.email);
  try {
    const row = (await query(
      `INSERT INTO app_users (id,email,role) VALUES ($1,$2,$3)
       ON CONFLICT (id) DO UPDATE SET
         email=COALESCE(EXCLUDED.email, app_users.email),
         role=CASE WHEN app_users.role='admin' OR $4 THEN 'admin' ELSE app_users.role END,
         updated_at=now()
       WHERE app_users.email IS DISTINCT FROM COALESCE(EXCLUDED.email, app_users.email)
          OR (app_users.role<>'admin' AND $4)
       RETURNING id,email,role,plan,created_at`,
      [userId, identity.email, role, role === "admin"],
    )).rows[0];
    // A no-op conflict returns no row; read the existing account instead.
    if (row) return mapAccount(row);
    const existing = (await query("SELECT id,email,role,plan,created_at FROM app_users WHERE id=$1", [userId])).rows[0];
    return existing
      ? mapAccount(existing)
      : { id: userId, email: identity.email, role, plan: "free", createdAt: new Date().toISOString() };
  } catch (err) {
    // A duplicate email should not lock the account out; fall back to the row.
    logger.warn({ err, userId }, "Unable to sync account row");
    const row = (await query("SELECT id,email,role,plan,created_at FROM app_users WHERE id=$1", [userId])).rows[0];
    if (row) return mapAccount(row);
    return { id: userId, email: identity.email, role, plan: "free", createdAt: new Date().toISOString() };
  }
}

function mapAccount(row: Record<string, unknown>): Account {
  return {
    id: String(row.id),
    email: (row.email as string | null) ?? null,
    role: resolveRole(row.role, row.email as string | null),
    plan: normalizePlan(row.plan),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

export async function getAccount(userId: string): Promise<Account | null> {
  const row = (await query("SELECT id,email,role,plan,created_at FROM app_users WHERE id=$1", [userId])).rows[0];
  return row ? mapAccount(row) : null;
}

export async function getAccountRole(userId: string | null | undefined): Promise<AccountRole | null> {
  if (!userId) return null;
  const account = await getAccount(userId);
  return account?.role ?? null;
}

export async function planForUser(userId: string | null | undefined): Promise<Plan> {
  if (!userId) return planFor("free");
  const account = await getAccount(userId);
  return planFor(account?.plan ?? "free");
}

export async function setAccountRole(userId: string, role: AccountRole): Promise<Account | null> {
  const row = (await query(
    "UPDATE app_users SET role=$2,updated_at=now() WHERE id=$1 RETURNING id,email,role,plan,created_at",
    [userId, normalizeRole(role)],
  )).rows[0];
  return row ? mapAccount(row) : null;
}

export async function setAccountPlan(userId: string, plan: PlanId): Promise<Account | null> {
  const row = (await query(
    "UPDATE app_users SET plan=$2,updated_at=now() WHERE id=$1 RETURNING id,email,role,plan,created_at",
    [userId, normalizePlan(plan)],
  )).rows[0];
  return row ? mapAccount(row) : null;
}

export interface AccountRow extends Account {
  projectCount: number;
  workspaceCount: number;
  runs30d: number;
  credits30d: number;
  lastActive: string | null;
}

export async function listAccounts(limit = 100): Promise<AccountRow[]> {
  const rows = (await query(
    `SELECT
       u.id, u.email, u.role, u.plan, u.created_at,
       (SELECT count(*)::int FROM projects p WHERE p.user_id=u.id OR p.created_by=u.id) AS project_count,
       (SELECT count(*)::int FROM workspaces w LEFT JOIN workspace_members m ON m.workspace_id=w.id
          WHERE w.created_by=u.id OR m.user_id=u.id) AS workspace_count,
       (SELECT count(*)::int FROM runs r JOIN projects p ON p.id=r.project_id
          WHERE (p.user_id=u.id OR p.created_by=u.id) AND r.created_at > now() - interval '30 days') AS runs_30d,
       (SELECT COALESCE(SUM(l.credits),0)::int FROM assist_ledger l
          WHERE l.scope_kind='user' AND l.scope_id=u.id
            AND l.created_at > now() - interval '30 days'
            AND l.action IN ('hint','explain','solution','generate','hint_free')) AS credits_30d,
       (SELECT MAX(r.created_at) FROM runs r JOIN projects p ON p.id=r.project_id
          WHERE p.user_id=u.id OR p.created_by=u.id) AS last_active
     FROM app_users u
     ORDER BY u.created_at DESC
     LIMIT $1`,
    [Math.max(1, Math.min(500, limit))],
  )).rows;
  return rows.map(row => ({
    ...mapAccount(row),
    projectCount: Number(row.project_count) || 0,
    workspaceCount: Number(row.workspace_count) || 0,
    runs30d: Number(row.runs_30d) || 0,
    credits30d: Number(row.credits_30d) || 0,
    lastActive: row.last_active instanceof Date ? row.last_active.toISOString() : (row.last_active as string | null) ?? null,
  }));
}

export interface AccountUsage {
  account: Pick<Account, "email" | "role" | "plan">;
  plan: Plan;
  credits: AssistStatus;
  projectCount: number;
  workspaceCount: number;
  runs30d: number;
  generations30d: number;
}

export async function accountUsage(userId: string, client: PoolClient | null = null): Promise<AccountUsage> {
  const account = client
    ? (await client.query("SELECT id,email,role,plan,created_at FROM app_users WHERE id=$1", [userId])).rows[0]
    : (await query("SELECT id,email,role,plan,created_at FROM app_users WHERE id=$1", [userId])).rows[0];
  const mapped = account ? mapAccount(account) : { id: userId, email: null, role: "user" as AccountRole, plan: "free" as PlanId, createdAt: new Date().toISOString() };
  const credits = await assistStatus({ kind: "user", id: userId }, client);
  const run = client
    ? (text: string, values: unknown[]) => client.query(text, values)
    : query;
  const counts = (await run(
    `SELECT
       (SELECT count(*)::int FROM projects p WHERE p.user_id=$1 OR p.created_by=$1) AS project_count,
       (SELECT count(*)::int FROM workspaces w LEFT JOIN workspace_members m ON m.workspace_id=w.id
          WHERE w.created_by=$1 OR m.user_id=$1) AS workspace_count,
       (SELECT count(*)::int FROM runs r JOIN projects p ON p.id=r.project_id
          WHERE (p.user_id=$1 OR p.created_by=$1) AND r.created_at > now() - interval '30 days') AS runs_30d,
       (SELECT count(*)::int FROM runs r JOIN projects p ON p.id=r.project_id
          WHERE (p.user_id=$1 OR p.created_by=$1) AND r.mode IN ('solution','generate')
            AND r.created_at > now() - interval '30 days') AS generations_30d`,
    [userId],
  )).rows[0] ?? {};
  return {
    account: { email: mapped.email, role: mapped.role, plan: mapped.plan },
    plan: planFor(mapped.plan),
    credits,
    projectCount: Number(counts.project_count) || 0,
    workspaceCount: Number(counts.workspace_count) || 0,
    runs30d: Number(counts.runs_30d) || 0,
    generations30d: Number(counts.generations_30d) || 0,
  };
}
