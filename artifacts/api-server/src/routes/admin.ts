import { Router, type IRouter } from "express";
import { z } from "zod";
import { requireAdmin } from "../middlewares/admin";
import { query, HttpError } from "../lib/store";
import { anonymizeActor, isEncryptionEnabled } from "../lib/crypto";
import { getSiteControls, invalidateSiteControlsCache, invalidateSuspendedActorsCache, recordActivity } from "../lib/site-controls";

const router: IRouter = Router();

// Public non-sensitive site status (used by frontend for maintenance banner / announcements)
router.get("/site-status", async (_req, res, next) => {
  try {
    const controls = await getSiteControls();
    res.json({
      maintenanceMode: controls.maintenanceMode,
      aiEnabled: controls.aiEnabled,
      guestAccessEnabled: controls.guestAccessEnabled,
      announcementBanner: controls.announcementBanner,
    });
  } catch (err) {
    next(err);
  }
});

// All routes below are strictly admin-only and return 404 for non-admins.
router.use("/admin", requireAdmin);

router.get("/admin/me", (_req, res) => {
  res.json({ isAdmin: true, encryptionActive: isEncryptionEnabled() });
});

router.get("/admin/overview", async (_req, res, next) => {
  try {
    const dbStart = Date.now();
    await query("SELECT 1");
    const dbLatencyMs = Date.now() - dbStart;

    const [
      countsRes,
      runsByStatusRes,
      projectsByLangRes,
      projectsByLevelRes,
      runsByModeRes,
      aiUsageRes,
      dailyActivityRes,
      recentActivityRes,
      actorsRes,
      suspendedRes,
      controls,
    ] = await Promise.all([
      query(`
        SELECT
          (SELECT count(*)::int FROM app_users) AS total_users,
          (SELECT count(*)::int FROM guest_sessions WHERE expires_at > now()) AS active_guests,
          (SELECT count(*)::int FROM workspaces) AS total_workspaces,
          (SELECT count(*)::int FROM workspaces WHERE kind = 'team') AS team_workspaces,
          (SELECT count(*)::int FROM projects) AS total_projects,
          (SELECT count(*)::int FROM projects WHERE created_at > now() - interval '24 hours') AS projects_24h,
          (SELECT count(*)::int FROM runs) AS total_runs,
          (SELECT count(*)::int FROM runs WHERE created_at > now() - interval '24 hours') AS runs_24h,
          (SELECT count(*)::int FROM tutor_messages) AS total_messages,
          (SELECT count(*)::int FROM feedback) AS total_feedback
      `),
      query(`SELECT status, count(*)::int AS count FROM runs GROUP BY status`),
      query(`SELECT language, count(*)::int AS count FROM projects GROUP BY language ORDER BY count DESC`),
      query(`SELECT level, count(*)::int AS count FROM projects GROUP BY level ORDER BY count DESC`),
      query(`SELECT mode, count(*)::int AS count FROM runs GROUP BY mode ORDER BY count DESC`),
      query(`
        SELECT
          COALESCE(SUM((details->>'inputTokens')::bigint), 0)::bigint AS input_tokens,
          COALESCE(SUM((details->>'outputTokens')::bigint), 0)::bigint AS output_tokens,
          COALESCE(SUM((details->>'totalTokens')::bigint), 0)::bigint AS total_tokens,
          COALESCE(SUM((details->>'costUsd')::numeric), 0)::float8 AS total_cost_usd,
          COALESCE(AVG(duration_ms), 0)::int AS avg_ai_ms
        FROM run_events
        WHERE step = 'ai' AND status = 'completed'
      `),
      query(`
        SELECT
          to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day,
          count(*)::int AS runs
        FROM runs
        WHERE created_at > now() - interval '14 days'
        GROUP BY 1
        ORDER BY 1 ASC
      `),
      query(`
        SELECT id, actor_hash, actor_kind, event_type, status, metadata, created_at
        FROM activity_logs
        ORDER BY created_at DESC
        LIMIT 80
      `),
      query(`
        SELECT
          actor_kind,
          raw_id,
          project_count,
          run_count,
          last_active
        FROM (
          SELECT
            'user' AS actor_kind,
            u.id AS raw_id,
            (SELECT count(*)::int FROM projects p LEFT JOIN workspaces w ON w.id = p.workspace_id WHERE p.user_id = u.id OR p.created_by = u.id OR w.created_by = u.id) AS project_count,
            (SELECT count(*)::int FROM runs r JOIN projects p ON p.id = r.project_id LEFT JOIN workspaces w ON w.id = p.workspace_id WHERE p.user_id = u.id OR p.created_by = u.id OR w.created_by = u.id) AS run_count,
            GREATEST(
              u.created_at,
              COALESCE((SELECT MAX(p.created_at) FROM projects p WHERE p.created_by = u.id OR p.user_id = u.id), u.created_at)
            ) AS last_active
          FROM app_users u
          UNION ALL
          SELECT
            'guest' AS actor_kind,
            g.id AS raw_id,
            (SELECT count(*)::int FROM projects p WHERE p.guest_id = g.id) AS project_count,
            (SELECT count(*)::int FROM runs r JOIN projects p ON p.id = r.project_id WHERE p.guest_id = g.id) AS run_count,
            GREATEST(
              g.created_at,
              COALESCE((SELECT MAX(p.created_at) FROM projects p WHERE p.guest_id = g.id), g.created_at)
            ) AS last_active
          FROM guest_sessions g
          WHERE g.expires_at > now()
        ) sub
        ORDER BY last_active DESC
        LIMIT 50
      `),
      query(`SELECT actor_hash, reason, suspended_at FROM suspended_actors`),
      getSiteControls(),
    ]);

    const suspendedMap = new Map<string, { reason: string; suspendedAt: string }>();
    for (const s of suspendedRes.rows) {
      suspendedMap.set(s.actor_hash, {
        reason: s.reason,
        suspendedAt: s.suspended_at instanceof Date ? s.suspended_at.toISOString() : String(s.suspended_at),
      });
    }

    const c = countsRes.rows[0] ?? {};
    const ai = aiUsageRes.rows[0] ?? {};

    // Strictly anonymized actors — zero emails, zero names, zero user content.
    const actors = actorsRes.rows.map((r) => {
      const kind = r.actor_kind === "user" ? "user" : "guest";
      const actorHash = anonymizeActor(kind, r.raw_id);
      const susp = suspendedMap.get(actorHash);
      return {
        actorHash,
        actorKind: kind,
        projectCount: Number(r.project_count) || 0,
        runCount: Number(r.run_count) || 0,
        lastActive: r.last_active instanceof Date ? r.last_active.toISOString() : String(r.last_active),
        suspended: Boolean(susp),
        suspendedReason: susp?.reason ?? null,
      };
    });

    res.json({
      privacy: {
        encryptionAtRest: isEncryptionEnabled() ? "AES-256-GCM" : "disabled",
        zeroKnowledgeTelemetry: true,
        userContentExposed: false,
      },
      health: {
        status: "healthy",
        dbLatencyMs,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      },
      metrics: {
        totalUsers: Number(c.total_users) || 0,
        activeGuests: Number(c.active_guests) || 0,
        totalWorkspaces: Number(c.total_workspaces) || 0,
        teamWorkspaces: Number(c.team_workspaces) || 0,
        totalProjects: Number(c.total_projects) || 0,
        projects24h: Number(c.projects_24h) || 0,
        totalRuns: Number(c.total_runs) || 0,
        runs24h: Number(c.runs_24h) || 0,
        totalMessages: Number(c.total_messages) || 0,
        totalFeedback: Number(c.total_feedback) || 0,
        aiInputTokens: Number(ai.input_tokens) || 0,
        aiOutputTokens: Number(ai.output_tokens) || 0,
        aiTotalTokens: Number(ai.total_tokens) || 0,
        aiEstimatedCostUsd: Number(ai.total_cost_usd) || 0,
        avgAiLatencyMs: Number(ai.avg_ai_ms) || 0,
      },
      breakdowns: {
        runsByStatus: runsByStatusRes.rows.map((r) => ({ status: r.status, count: Number(r.count) })),
        projectsByLanguage: projectsByLangRes.rows.map((r) => ({ language: r.language, count: Number(r.count) })),
        projectsByLevel: projectsByLevelRes.rows.map((r) => ({ level: r.level, count: Number(r.count) })),
        runsByMode: runsByModeRes.rows.map((r) => ({ mode: r.mode, count: Number(r.count) })),
        dailyRuns: dailyActivityRes.rows.map((r) => ({ day: r.day, runs: Number(r.runs) })),
      },
      recentActivity: recentActivityRes.rows.map((r) => ({
        id: r.id,
        actorHash: r.actor_hash,
        actorKind: r.actor_kind,
        eventType: r.event_type,
        status: r.status,
        metadata: r.metadata ?? null,
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      })),
      actors,
      controls,
    });
  } catch (err) {
    next(err);
  }
});

const updateControlsSchema = z.object({
  maintenanceMode: z.boolean().optional(),
  aiEnabled: z.boolean().optional(),
  guestAccessEnabled: z.boolean().optional(),
  maxProjectsPerWorkspace: z.number().int().min(1).max(100).optional(),
  maxRunsPer10Min: z.number().int().min(1).max(200).optional(),
  announcementBanner: z.string().trim().max(300).nullable().optional(),
});

router.patch("/admin/controls", async (req, res, next) => {
  try {
    const parsed = updateControlsSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "Invalid control settings.");
    const current = await getSiteControls();
    const nextControls = {
      maintenanceMode: parsed.data.maintenanceMode ?? current.maintenanceMode,
      aiEnabled: parsed.data.aiEnabled ?? current.aiEnabled,
      guestAccessEnabled: parsed.data.guestAccessEnabled ?? current.guestAccessEnabled,
      maxProjectsPerWorkspace: parsed.data.maxProjectsPerWorkspace ?? current.maxProjectsPerWorkspace,
      maxRunsPer10Min: parsed.data.maxRunsPer10Min ?? current.maxRunsPer10Min,
      announcementBanner: parsed.data.announcementBanner !== undefined
        ? (parsed.data.announcementBanner || null)
        : current.announcementBanner,
    };

    await query(
      `INSERT INTO site_settings (id, maintenance_mode, ai_enabled, guest_access_enabled, max_projects_per_workspace, max_runs_per_10min, announcement_banner, updated_at)
       VALUES ('global', $1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (id) DO UPDATE SET
         maintenance_mode = EXCLUDED.maintenance_mode,
         ai_enabled = EXCLUDED.ai_enabled,
         guest_access_enabled = EXCLUDED.guest_access_enabled,
         max_projects_per_workspace = EXCLUDED.max_projects_per_workspace,
         max_runs_per_10min = EXCLUDED.max_runs_per_10min,
         announcement_banner = EXCLUDED.announcement_banner,
         updated_at = now()`,
      [
        nextControls.maintenanceMode,
        nextControls.aiEnabled,
        nextControls.guestAccessEnabled,
        nextControls.maxProjectsPerWorkspace,
        nextControls.maxRunsPer10Min,
        nextControls.announcementBanner,
      ],
    );

    invalidateSiteControlsCache();
    await recordActivity({
      actorKind: "system",
      actorRawId: "admin",
      eventType: "admin.controls_updated",
      status: "ok",
      metadata: {
        maintenanceMode: nextControls.maintenanceMode,
        aiEnabled: nextControls.aiEnabled,
        guestAccessEnabled: nextControls.guestAccessEnabled,
      },
    });

    res.json(await getSiteControls());
  } catch (err) {
    next(err);
  }
});

const actorHashParam = (value: unknown) => {
  if (typeof value !== "string" || !/^(usr|gst)_[a-f0-9]{12}$/.test(value)) {
    throw new HttpError(400, "Invalid anonymized actor hash.");
  }
  return value;
};

router.post("/admin/actors/:actorHash/suspend", async (req, res, next) => {
  try {
    const actorHash = actorHashParam(req.params.actorHash);
    const reason = typeof req.body?.reason === "string" && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 200)
      : "Suspended by administrator";
    await query(
      `INSERT INTO suspended_actors (actor_hash, reason, suspended_at)
       VALUES ($1, $2, now())
       ON CONFLICT (actor_hash) DO UPDATE SET reason = EXCLUDED.reason, suspended_at = now()`,
      [actorHash, reason],
    );
    invalidateSuspendedActorsCache();
    await recordActivity({
      actorKind: "system",
      actorRawId: "admin",
      eventType: "admin.actor_suspended",
      status: "ok",
      metadata: { targetHash: actorHash },
    });
    res.json({ ok: true, actorHash, suspended: true });
  } catch (err) {
    next(err);
  }
});

router.delete("/admin/actors/:actorHash/suspend", async (req, res, next) => {
  try {
    const actorHash = actorHashParam(req.params.actorHash);
    await query("DELETE FROM suspended_actors WHERE actor_hash=$1", [actorHash]);
    invalidateSuspendedActorsCache();
    await recordActivity({
      actorKind: "system",
      actorRawId: "admin",
      eventType: "admin.actor_unsuspended",
      status: "ok",
      metadata: { targetHash: actorHash },
    });
    res.json({ ok: true, actorHash, suspended: false });
  } catch (err) {
    next(err);
  }
});

export default router;
