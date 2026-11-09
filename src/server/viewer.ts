/**
 * The signed-in account for a request, loaded fresh from the database so role changes,
 * suspensions and two-factor status take effect immediately.
 */
import { eq } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { getDb } from "@/db/client";
import { user } from "@/db/schema";
import { isLocale, type Locale } from "@/i18n";
import { getAuth } from "./auth";
import { AppError, forbidden, unauthorized } from "./errors";

export type Role = "user" | "reviewer" | "admin" | "owner";

export type Viewer = {
  id: string;
  handle: string;
  email: string;
  role: Role;
  locale: Locale;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  createdAt: Date;
  suspendedUntil: Date | null;
  synthetic: boolean;
};

export async function loadViewer(db: DbOrTx, userId: string): Promise<Viewer | null> {
  const [u] = await db.select().from(user).where(eq(user.id, userId)).limit(1);
  if (!u) return null;
  return {
    id: u.id,
    handle: u.handle,
    email: u.email,
    role: u.role as Role,
    locale: isLocale(u.locale) ? u.locale : "pl",
    emailVerified: u.emailVerified,
    twoFactorEnabled: Boolean(u.twoFactorEnabled),
    createdAt: u.createdAt,
    suspendedUntil: u.suspendedUntil,
    synthetic: u.synthetic,
  };
}

export async function getViewer(headers: Headers): Promise<Viewer | null> {
  const session = await getAuth().api.getSession({ headers });
  if (!session?.user) return null;
  const viewer = await loadViewer(getDb(), session.user.id);
  // Better Auth refuses sign-in before verification; this guards any session created otherwise.
  if (!viewer || !viewer.emailVerified) return null;
  return viewer;
}

export function requireUser(viewer: Viewer | null): Viewer {
  if (!viewer) throw unauthorized();
  return viewer;
}

/** For actions that publish or change shared content. */
export function requireActive(viewer: Viewer | null): Viewer {
  const v = requireUser(viewer);
  if (v.suspendedUntil && v.suspendedUntil > new Date()) {
    throw forbidden("account_suspended", { until: v.suspendedUntil.toISOString() });
  }
  return v;
}

export const isReviewerRole = (role: Role) => role === "reviewer" || role === "admin" || role === "owner";
export const isAdminRole = (role: Role) => role === "admin" || role === "owner";

/** Privileged accounts must have two-factor authentication enabled before acting. */
function requirePrivileged(viewer: Viewer | null, allowed: (r: Role) => boolean, code: string): Viewer {
  const v = requireActive(viewer);
  if (!allowed(v.role)) throw forbidden(code);
  if (!v.twoFactorEnabled) throw new AppError("two_factor_required", 403);
  return v;
}

export const requireReviewer = (viewer: Viewer | null) => requirePrivileged(viewer, isReviewerRole, "reviewer_only");
export const requireAdmin = (viewer: Viewer | null) => requirePrivileged(viewer, isAdminRole, "admin_only");
export const requireOwner = (viewer: Viewer | null) => requirePrivileged(viewer, (r) => r === "owner", "owner_only");
