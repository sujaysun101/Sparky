import type { Request, Response, NextFunction } from "express";
import { getAuth } from "@clerk/express";
import { HttpError } from "../lib/store";
import { clerkIdentity, getAccountRole } from "../lib/accounts";
import { isBootstrapAdminEmail } from "../lib/roles";

const ADMIN_CACHE_TTL_MS = 60_000;
const ADMIN_CACHE_MAX = 2_000;
const adminCache = new Map<string, { value: boolean; expiresAt: number }>();

export function invalidateAdminCache(userId?: string) {
  if (userId) adminCache.delete(userId);
  else adminCache.clear();
}

// Authorization is decided by the database, not by a Clerk metadata string a
// client could try to influence. Clerk only supplies identity and email.
export async function checkIsAdmin(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const now = Date.now();
  const cached = adminCache.get(userId);
  if (cached && cached.expiresAt > now) return cached.value;

  let isAdmin = false;
  const storedRole = await getAccountRole(userId);
  if (storedRole === "admin") {
    isAdmin = true;
  } else {
    const identity = await clerkIdentity(userId);
    isAdmin = isBootstrapAdminEmail(identity.email) || identity.metadataRole === "admin";
  }

  if (adminCache.size >= ADMIN_CACHE_MAX) {
    for (const [key, entry] of adminCache) {
      if (entry.expiresAt <= now) adminCache.delete(key);
    }
    if (adminCache.size >= ADMIN_CACHE_MAX) {
      const oldest = adminCache.keys().next().value;
      if (oldest !== undefined) adminCache.delete(oldest);
    }
  }
  adminCache.set(userId, { value: isAdmin, expiresAt: now + ADMIN_CACHE_TTL_MS });
  return isAdmin;
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (process.env.GUEST_ONLY === "1") throw new HttpError(404, "Not found.");
    const auth = getAuth(req);
    const ok = await checkIsAdmin(auth.userId);
    if (!ok) {
      // Return 404 so the admin API remains invisible to non-admin users.
      throw new HttpError(404, "Not found.");
    }
    next();
  } catch (err) {
    next(err);
  }
}
