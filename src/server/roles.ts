/**
 * Reviewer appointments and removals. Every change records an explanation and is public.
 * Grades never grant reviewer powers; appointment is by invitation only.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, type Db, type DbOrTx } from "@/db/client";
import { manipulationFlags, reviewerInvitations, roleEvents, user } from "@/db/schema";
import { sanitizeDisplayText } from "@/lib/text";
import { conflict, forbidden, invalid, notFound, pgCode } from "./errors";
import { notify } from "./notifications";
import { requireAdmin, requireOwner, requireUser, type Role, type Viewer } from "./viewer";

const explain = (s: string) => {
  const t = sanitizeDisplayText(s ?? "").trim();
  if (t.length < 10) throw invalid("explanation_required");
  return t.slice(0, 2000);
};

async function byHandle(db: DbOrTx, handle: string) {
  const [u] = await db.select().from(user).where(sql`lower(${user.handle}) = lower(${handle})`);
  if (!u) throw notFound("user_not_found");
  return u;
}

export async function inviteReviewer(viewer: Viewer | null, handle: string, explanation: string, db: Db = getDb()) {
  const admin = requireAdmin(viewer);
  const text = explain(explanation);
  const target = await byHandle(db, handle);
  if (target.role !== "user") throw conflict("already_privileged");
  try {
    const [inv] = await db.insert(reviewerInvitations).values({ inviteeId: target.id, invitedBy: admin.id, explanation: text }).returning();
    await notify(db, target.id, "reviewer_invitation", `invitation:${inv!.id}`, { invitationId: inv!.id });
    return inv!;
  } catch (err) {
    if (pgCode(err) === "23505") throw conflict("invitation_pending");
    throw err;
  }
}

export async function respondToInvitation(viewer: Viewer | null, invitationId: string, accept: boolean, db: Db = getDb()) {
  const v = requireUser(viewer);
  return db.transaction(async (tx) => {
    const [inv] = await tx.select().from(reviewerInvitations).where(and(eq(reviewerInvitations.id, invitationId), eq(reviewerInvitations.inviteeId, v.id))).for("update");
    if (!inv) throw notFound();
    if (inv.status !== "pending") throw conflict("invitation_closed");
    await tx.update(reviewerInvitations).set({ status: accept ? "accepted" : "declined", respondedAt: new Date() }).where(eq(reviewerInvitations.id, inv.id));
    if (accept) {
      const [u] = await tx.select().from(user).where(eq(user.id, v.id)).for("update");
      if (u!.role === "user") {
        await tx.update(user).set({ role: "reviewer" }).where(eq(user.id, v.id));
        await tx.insert(roleEvents).values({ userId: v.id, handleSnapshot: u!.handle, roleFrom: "user", roleTo: "reviewer", explanation: inv.explanation, actorId: inv.invitedBy });
      }
    }
  });
}

export async function revokeInvitation(viewer: Viewer | null, invitationId: string, db: Db = getDb()) {
  requireAdmin(viewer);
  const res = await db.update(reviewerInvitations).set({ status: "revoked", respondedAt: new Date() }).where(and(eq(reviewerInvitations.id, invitationId), eq(reviewerInvitations.status, "pending"))).returning({ id: reviewerInvitations.id });
  if (res.length === 0) throw notFound();
}

/**
 * Changes a role with a recorded explanation. Removing a reviewer for misconduct must cite a
 * manipulation finding confirmed by two reviewers; disagreement alone is not misconduct.
 */
export async function changeRole(viewer: Viewer | null, handle: string, to: Role, explanation: string, misconductFlagId: string | null, db: Db = getDb()) {
  const actor = to === "admin" ? requireOwner(viewer) : requireAdmin(viewer);
  const text = explain(explanation);
  return db.transaction(async (tx) => {
    const target = await byHandle(tx, handle);
    if (target.id === actor.id) throw forbidden("cannot_change_own_role");
    if (target.role === "owner" || to === "owner") throw forbidden("owner_role_fixed");
    if (target.role === "admin" && actor.role !== "owner") throw forbidden("owner_only");
    if (to === "reviewer" && target.role === "user") throw invalid("use_invitation");
    if (target.role === to) throw conflict("role_unchanged");
    if (misconductFlagId) {
      const [f] = await tx.select().from(manipulationFlags).where(eq(manipulationFlags.id, misconductFlagId));
      if (!f || f.status !== "confirmed" || f.subjectUserId !== target.id) throw invalid("misconduct_needs_confirmed_finding");
    }
    await tx.update(user).set({ role: to }).where(eq(user.id, target.id));
    await tx.insert(roleEvents).values({ userId: target.id, handleSnapshot: target.handle, roleFrom: target.role, roleTo: to, explanation: misconductFlagId ? `${text} [finding ${misconductFlagId}]` : text, actorId: actor.id });
    await notify(tx, target.id, "role_changed", `role:${target.id}:${Date.now()}`, { from: target.role, to });
  });
}

export async function publicRoster(db: DbOrTx) {
  const current = await db.select({ handle: user.handle, role: user.role, twoFactor: user.twoFactorEnabled, synthetic: user.synthetic }).from(user).where(sql`${user.role} <> 'user'`).orderBy(user.handle);
  const history = await db.select().from(roleEvents).orderBy(desc(roleEvents.createdAt)).limit(200);
  return { current, history };
}

export async function myInvitations(db: DbOrTx, userId: string) {
  return db.select().from(reviewerInvitations).where(and(eq(reviewerInvitations.inviteeId, userId), eq(reviewerInvitations.status, "pending")));
}

export async function pendingInvitations(db: DbOrTx) {
  return db.select({ inv: reviewerInvitations, handle: user.handle }).from(reviewerInvitations).innerJoin(user, eq(user.id, reviewerInvitations.inviteeId)).where(eq(reviewerInvitations.status, "pending"));
}
