import { Router, type IRouter } from "express";
import { invalidateAdminCache, requireAdmin } from "../middlewares/admin";
import { guest } from "../middlewares/guest";
import { HttpError, query } from "../lib/store";
import { assistStatus } from "../lib/assist";
import {
  accountUsage,
  clerkIdentity,
  ensureAccount,
  getAccount,
  listAccounts,
  setAccountPlan,
  setAccountRole,
} from "../lib/accounts";
import { normalizePlan, normalizeRole, planFor, planCatalog } from "../lib/roles";

const router: IRouter = Router();

// Public plan catalog. Pricing is code, not a marketing page that can drift
// away from the limits the server actually enforces.
router.get("/plans", (_req, res) => {
  res.json({ plans: planCatalog() });
});

router.get("/account", guest, async (req, res): Promise<void> => {
  if (req.owner.kind === "guest") {
    const credits = await assistStatus({ kind: "guest", id: req.owner.id });
    const counts = (await query(
      `SELECT
         (SELECT count(*)::int FROM projects WHERE guest_id=$1) AS project_count,
         (SELECT count(*)::int FROM runs r JOIN projects p ON p.id=r.project_id
            WHERE p.guest_id=$1 AND r.created_at > now() - interval '30 days') AS runs_30d,
         (SELECT count(*)::int FROM runs r JOIN projects p ON p.id=r.project_id
            WHERE p.guest_id=$1 AND r.mode IN ('solution','generate')
              AND r.created_at > now() - interval '30 days') AS generations_30d`,
      [req.owner.id],
    )).rows[0] ?? {};
    res.json({
      account: { email: null, role: "user", plan: "free" },
      plan: planFor("free"),
      credits,
      projectCount: Number(counts.project_count) || 0,
      workspaceCount: 0,
      runs30d: Number(counts.runs_30d) || 0,
      generations30d: Number(counts.generations_30d) || 0,
      guest: true,
    });
    return;
  }
  const identity = await clerkIdentity(req.owner.id);
  await ensureAccount(req.owner.id, identity);
  const usage = await accountUsage(req.owner.id);
  res.json({ ...usage, guest: false });
});

// Admin-only account administration. Every route returns 404 for non-admins so
// the surface is not discoverable.
router.get("/admin/accounts", requireAdmin, async (req, res): Promise<void> => {
  const limit = Number(req.query.limit ?? 100);
  res.json({
    accounts: await listAccounts(Number.isFinite(limit) ? limit : 100),
    plans: planCatalog(),
  });
});

router.patch("/admin/accounts/:userId", requireAdmin, async (req, res): Promise<void> => {
  const raw = req.params.userId;
  const userId = Array.isArray(raw) ? raw[0] : raw;
  if (!userId || userId.length > 255) throw new HttpError(400, "Invalid account identifier.");
  const body = req.body as { role?: unknown; plan?: unknown };
  if (body.role === undefined && body.plan === undefined) {
    throw new HttpError(400, "Choose a role or plan to change.");
  }
  const existing = await getAccount(userId);
  if (!existing) throw new HttpError(404, "Account not found.");
  let updated = existing;
  if (body.role !== undefined) {
    updated = (await setAccountRole(userId, normalizeRole(body.role))) ?? updated;
    invalidateAdminCache(userId);
  }
  if (body.plan !== undefined) {
    updated = (await setAccountPlan(userId, normalizePlan(body.plan))) ?? updated;
  }
  res.json({ account: updated });
});

export default router;
