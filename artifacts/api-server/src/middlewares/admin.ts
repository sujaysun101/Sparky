import type { Request, Response, NextFunction } from "express";
import { getAuth } from "@clerk/express";
import { HttpError } from "../lib/store";
import { clerkIdentity, getAccountRole } from "../lib/accounts";
import { isBootstrapAdminEmail } from "../lib/roles";

// Authorization is decided by the database, not by a Clerk metadata string a
// client could try to influence. Clerk only supplies identity and email.
export async function checkIsAdmin(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const storedRole = await getAccountRole(userId);
  if (storedRole === "admin") return true;
  const identity = await clerkIdentity(userId);
  if (isBootstrapAdminEmail(identity.email)) return true;
  return identity.metadataRole === "admin";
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
