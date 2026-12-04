import type { Request, Response, NextFunction } from "express";
import { clerkClient, getAuth } from "@clerk/express";
import { HttpError } from "../lib/store";

const adminCache = new Map<string, { isAdmin: boolean; expiresAt: number }>();

export async function checkIsAdmin(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const cached = adminCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.isAdmin;
  }
  try {
    const user = await clerkClient.users.getUser(userId);
    const priv = (user.privateMetadata as Record<string, unknown> | undefined)?.role;
    const pub = (user.publicMetadata as Record<string, unknown> | undefined)?.role;
    const isAdmin = priv === "admin" || pub === "admin";
    adminCache.set(userId, { isAdmin, expiresAt: Date.now() + 60_000 });
    return isAdmin;
  } catch {
    return false;
  }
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
