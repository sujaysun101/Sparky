import type { Request, Response, NextFunction } from "express";
import { createHash, randomBytes } from "node:crypto";
import { getAuth } from "@clerk/express";
import { query, transaction, uid, HttpError, ensurePersonalWorkspace, type ProjectOwner } from "../lib/store";
import { getSiteControls, isActorSuspended } from "../lib/site-controls";
import { checkIsAdmin } from "./admin";
import { clerkIdentity, ensureAccount } from "../lib/accounts";

declare global {
  namespace Express { interface Request { owner: ProjectOwner } }
}
const buckets = new Map<string, { count: number; reset: number }>();
const PERSONAL_WS_TTL_MS = 10 * 60_000;
const PERSONAL_WS_MAX = 5_000;
const personalWorkspaceCache = new Map<string, { workspaceId: string; expiresAt: number }>();

// Guest-only previews do not mount clerkMiddleware, so getAuth would throw.
function safeUserId(req: Request): string | null {
  try {
    return getAuth(req).userId ?? null;
  } catch {
    return null;
  }
}

export async function guest(req: Request, res: Response, next: NextFunction) {
  // Several routers mount this middleware, so a single request can pass through
  // it more than once. Without this guard each pass with no cookie would mint a
  // new guest session and set another cookie, leaving orphan rows behind.
  if (req.owner) { next(); return; }
  try {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      if (req.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "Cross-site writes are not allowed.");
      const origin = req.get("origin");
      if (origin && new URL(origin).host !== req.get("host") && new URL(origin).host !== req.get("x-forwarded-host")) {
        throw new HttpError(403, "This request must come from Sparky.");
      }
    }
    const ip = req.ip || "unknown";
    const now = Date.now();
    if (buckets.size > 10000) for (const [key, value] of buckets) if (value.reset < now) buckets.delete(key);
    const bucket = buckets.get(ip);
    if (bucket && bucket.reset > now) {
      bucket.count++;
      if (bucket.count > 300) throw new HttpError(429, "Too many requests. Please wait a minute.");
    } else buckets.set(ip, { count: 1, reset: now + 60000 });
    const isWrite = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    const userId = safeUserId(req);
    const controls = await getSiteControls();
    let isAdminChecked: boolean | undefined;
    const getIsAdmin = async () => {
      if (isAdminChecked === undefined) isAdminChecked = await checkIsAdmin(userId);
      return isAdminChecked;
    };
    if (controls.maintenanceMode && isWrite && !(await getIsAdmin())) {
      throw new HttpError(503, "Sparky is temporarily in maintenance mode. Please try again shortly.");
    }
    let token: unknown = req.cookies?.sparky_guest;
    if (userId) {
      if (await isActorSuspended("user", userId) && !(await getIsAdmin())) {
        throw new HttpError(403, "This account has been suspended by an administrator.");
      }
      const hasGuestToken = typeof token === "string" && /^[a-f0-9]{64}$/.test(token);
      const cachedWs = personalWorkspaceCache.get(userId);
      if (!hasGuestToken && cachedWs && cachedWs.expiresAt > now) {
        req.owner = { kind: "user", id: userId, personalWorkspaceId: cachedWs.workspaceId };
        next();
        return;
      }
      const identity = await clerkIdentity(userId);
      await ensureAccount(userId, identity);
      const personalWorkspaceId = await transaction(async c => {
        const personalId = await ensurePersonalWorkspace(c, userId);
        if (hasGuestToken) {
          const hash = createHash("sha256").update(token as string).digest("hex");
          const session = (await c.query("SELECT id FROM guest_sessions WHERE token_hash=$1 AND expires_at>now()", [hash])).rows[0];
          if (session) {
            await c.query(
              "UPDATE projects SET workspace_id=$1,guest_id=NULL,user_id=NULL,created_by=COALESCE(created_by,$2) WHERE guest_id=$3 AND workspace_id IS NULL",
              [personalId, userId, session.id],
            );
          }
        }
        return personalId;
      });
      if (hasGuestToken) {
        res.clearCookie("sparky_guest", { path: "/" });
        if (req.cookies) delete req.cookies.sparky_guest;
      }
      if (personalWorkspaceCache.size >= PERSONAL_WS_MAX) {
        for (const [key, value] of personalWorkspaceCache) {
          if (value.expiresAt <= now) personalWorkspaceCache.delete(key);
        }
        if (personalWorkspaceCache.size >= PERSONAL_WS_MAX) {
          const oldest = personalWorkspaceCache.keys().next().value;
          if (oldest !== undefined) personalWorkspaceCache.delete(oldest);
        }
      }
      personalWorkspaceCache.set(userId, { workspaceId: personalWorkspaceId, expiresAt: now + PERSONAL_WS_TTL_MS });
      req.owner = { kind: "user", id: userId, personalWorkspaceId };
      next();
      return;
    }
    if (typeof token === "string" && /^[a-f0-9]{64}$/.test(token)) {
      const hash = createHash("sha256").update(token).digest("hex");
      const row = (await query("SELECT id FROM guest_sessions WHERE token_hash=$1 AND expires_at>now()", [hash])).rows[0];
      if (row) {
        if (await isActorSuspended("guest", row.id)) {
          throw new HttpError(403, "This session has been suspended by an administrator.");
        }
        req.owner = { kind: "guest", id: row.id };
        next();
        return;
      }
    }
    token = randomBytes(32).toString("hex");
    const guestId = uid();
    await query("INSERT INTO guest_sessions (id,token_hash,expires_at) VALUES ($1,$2,now()+interval '30 days')",
      [guestId, createHash("sha256").update(token as string).digest("hex")]);
    res.cookie("sparky_guest", token, {
      httpOnly: true, secure: req.secure || req.get("x-forwarded-proto") === "https",
      sameSite: "lax", maxAge: 30 * 86400000, path: "/",
    });
    // Keep the parsed cookie in sync so any later pass in this request reuses
    // the session instead of creating another one.
    if (req.cookies) req.cookies.sparky_guest = token;
    req.owner = { kind: "guest", id: guestId };
    next();
  } catch (err) { next(err); }
}
