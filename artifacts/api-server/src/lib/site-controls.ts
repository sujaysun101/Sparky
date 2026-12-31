import { query, uid } from "./store";
import { anonymizeActor } from "./crypto";
import { logger } from "./logger";

export interface SiteControls {
  maintenanceMode: boolean;
  aiEnabled: boolean;
  guestAccessEnabled: boolean;
  maxProjectsPerWorkspace: number;
  maxRunsPer10Min: number;
  announcementBanner: string | null;
  updatedAt: string;
}

const DEFAULT_CONTROLS: SiteControls = {
  maintenanceMode: false,
  aiEnabled: true,
  guestAccessEnabled: true,
  maxProjectsPerWorkspace: 10,
  maxRunsPer10Min: 15,
  announcementBanner: null,
  updatedAt: new Date(0).toISOString(),
};

let cachedControls: { value: SiteControls; expiresAt: number } | null = null;

export function invalidateSiteControlsCache() {
  cachedControls = null;
}

export async function getSiteControls(): Promise<SiteControls> {
  if (cachedControls && cachedControls.expiresAt > Date.now()) {
    return cachedControls.value;
  }
  try {
    const { rows } = await query("SELECT * FROM site_settings WHERE id='global'");
    const row = rows[0];
    if (!row) {
      await query(
        "INSERT INTO site_settings (id) VALUES ('global') ON CONFLICT (id) DO NOTHING",
      );
      cachedControls = { value: { ...DEFAULT_CONTROLS, updatedAt: new Date().toISOString() }, expiresAt: Date.now() + 5000 };
      return cachedControls.value;
    }
    const controls: SiteControls = {
      maintenanceMode: Boolean(row.maintenance_mode),
      aiEnabled: Boolean(row.ai_enabled),
      guestAccessEnabled: Boolean(row.guest_access_enabled),
      maxProjectsPerWorkspace: Number(row.max_projects_per_workspace) || 10,
      maxRunsPer10Min: Number(row.max_runs_per_10min) || 15,
      announcementBanner: row.announcement_banner ?? null,
      updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    };
    cachedControls = { value: controls, expiresAt: Date.now() + 5000 };
    return controls;
  } catch (err) {
    logger.warn({ err }, "Failed to read site_settings; falling back to defaults");
    return DEFAULT_CONTROLS;
  }
}

const SUSPENDED_TTL_MS = 15_000;
let cachedSuspended: { set: Set<string>; expiresAt: number } | null = null;

export function invalidateSuspendedActorsCache() {
  cachedSuspended = null;
}

export async function isActorSuspended(kind: "user" | "guest", rawId: string): Promise<boolean> {
  try {
    const hash = anonymizeActor(kind, rawId);
    const now = Date.now();
    if (!cachedSuspended || cachedSuspended.expiresAt <= now) {
      const { rows } = await query("SELECT actor_hash FROM suspended_actors");
      cachedSuspended = {
        set: new Set(rows.map((r) => r.actor_hash as string)),
        expiresAt: now + SUSPENDED_TTL_MS,
      };
    }
    return cachedSuspended.set.has(hash);
  } catch {
    return false;
  }
}

export async function recordActivity(params: {
  actorKind: "user" | "guest" | "system";
  actorRawId: string;
  eventType: string;
  status?: "ok" | "error" | "rate_limited" | "blocked";
  metadata?: Record<string, string | number | boolean | null>;
}): Promise<void> {
  try {
    const actorHash = params.actorKind === "system"
      ? "sys_admin"
      : anonymizeActor(params.actorKind, params.actorRawId);
    await query(
      "INSERT INTO activity_logs (id, actor_hash, actor_kind, event_type, status, metadata) VALUES ($1,$2,$3,$4,$5,$6)",
      [
        uid(),
        actorHash,
        params.actorKind,
        params.eventType,
        params.status ?? "ok",
        params.metadata ? JSON.stringify(params.metadata) : null,
      ],
    );
  } catch (err) {
    logger.warn({ err, eventType: params.eventType }, "Failed to record anonymized activity log");
  }
}
