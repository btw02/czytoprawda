/**
 * Reporting, blocking, content moderation and manipulation flags.
 * Automatic signals only open flags for investigation; findings of manipulation require two
 * unconflicted reviewers to agree, and lasting suspensions require a confirmed finding.
 */
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { getDb, type Db, type DbOrTx } from "@/db/client";
import {
  blocks,
  challengeVotes,
  challenges,
  claims,
  comments,
  evidenceContributions,
  manipulationFlags,
  manipulationReviews,
  moderationActions,
  opinions,
  reports,
  user,
} from "@/db/schema";
import { sanitizeDisplayText } from "@/lib/text";
import { conflict, forbidden, invalid, notFound, pgCode } from "./errors";
import { notify } from "./notifications";
import { enforceRate } from "./ratelimit";
import { requireActive, requireAdmin, requireReviewer, requireUser, type Viewer } from "./viewer";

export type ReportTarget = "claim" | "comment" | "evidence" | "challenge" | "user";
export type ReportReason = "spam" | "harassment" | "personal_data" | "illegal" | "fabricated_source" | "manipulation" | "other";

async function targetOwner(db: DbOrTx, kind: ReportTarget, id: string): Promise<{ exists: boolean; ownerId: string | null; claimId: string | null }> {
  const uuid = /^[0-9a-f-]{36}$/i.test(id);
  if (kind === "user") {
    const [u] = await db.select({ id: user.id }).from(user).where(eq(user.id, id));
    return { exists: Boolean(u), ownerId: u?.id ?? null, claimId: null };
  }
  if (!uuid) return { exists: false, ownerId: null, claimId: null };
  if (kind === "claim") {
    const [c] = await db.select({ ownerId: claims.publisherId, claimId: claims.id }).from(claims).where(eq(claims.id, id));
    return { exists: Boolean(c), ownerId: c?.ownerId ?? null, claimId: c?.claimId ?? null };
  }
  if (kind === "comment") {
    const [c] = await db.select({ ownerId: comments.userId, claimId: comments.claimId }).from(comments).where(eq(comments.id, id));
    return { exists: Boolean(c), ownerId: c?.ownerId ?? null, claimId: c?.claimId ?? null };
  }
  if (kind === "evidence") {
    const [c] = await db.select({ ownerId: evidenceContributions.userId, claimId: evidenceContributions.claimId }).from(evidenceContributions).where(eq(evidenceContributions.id, id));
    return { exists: Boolean(c), ownerId: c?.ownerId ?? null, claimId: c?.claimId ?? null };
  }
  const [c] = await db.select({ ownerId: challenges.createdBy, claimId: challenges.claimId }).from(challenges).where(eq(challenges.id, id));
  return { exists: Boolean(c), ownerId: c?.ownerId ?? null, claimId: c?.claimId ?? null };
}

export async function fileReport(viewer: Viewer | null, input: { targetKind: ReportTarget; targetId: string; reason: ReportReason; details?: string }, db: Db = getDb()) {
  const v = requireUser(viewer);
  const target = await targetOwner(db, input.targetKind, input.targetId);
  if (!target.exists) throw notFound();
  if (target.ownerId === v.id) throw invalid("cannot_report_own_content");
  await enforceRate(db, v.id, "report");
  try {
    const [r] = await db
      .insert(reports)
      .values({ reporterId: v.id, targetKind: input.targetKind, targetId: input.targetId, reason: input.reason, details: input.details ? sanitizeDisplayText(input.details).slice(0, 2000) : null })
      .returning();
    return r!;
  } catch (err) {
    if (pgCode(err) === "23505") throw conflict("already_reported");
    throw err;
  }
}

async function setHidden(tx: DbOrTx, kind: ReportTarget, id: string, hidden: boolean, reason: string) {
  if (kind === "comment") await tx.update(comments).set({ status: hidden ? "hidden" : "visible", hiddenReason: hidden ? reason : null }).where(and(eq(comments.id, id), sql`status <> 'deleted'`));
  else if (kind === "evidence") await tx.update(evidenceContributions).set({ hidden }).where(eq(evidenceContributions.id, id));
  else if (kind === "claim") await tx.update(claims).set({ status: hidden ? "hidden" : "active", updatedAt: new Date() }).where(eq(claims.id, id));
  else throw invalid("cannot_hide_target");
}

export async function handleReport(viewer: Viewer | null, reportId: string, action: "dismiss" | "hide", note: string, db: Db = getDb()) {
  const mod = requireReviewer(viewer);
  if (!note?.trim()) throw invalid("explanation_required");
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(reports).where(eq(reports.id, reportId)).for("update");
    if (!r) throw notFound();
    if (r.status !== "open") throw conflict("report_closed");
    const target = await targetOwner(tx, r.targetKind as ReportTarget, r.targetId);
    if (target.ownerId === mod.id || r.reporterId === mod.id) throw forbidden("conflict_of_interest", { reasons: ["own_content"] });
    if (action === "hide") {
      await setHidden(tx, r.targetKind as ReportTarget, r.targetId, true, note.trim());
      await tx.insert(moderationActions).values({ actorId: mod.id, targetKind: r.targetKind, targetId: r.targetId, action: "hide", reason: sanitizeDisplayText(note.trim()) });
    }
    await tx.update(reports).set({ status: action === "hide" ? "actioned" : "dismissed", handledBy: mod.id, handledAt: new Date(), resolutionNote: sanitizeDisplayText(note.trim()) }).where(eq(reports.id, r.id));
    if (r.reporterId) await notify(tx, r.reporterId, "report_handled", `report:${r.id}`, { reportId: r.id, action });
  });
}

export async function restoreContent(viewer: Viewer | null, kind: ReportTarget, id: string, reason: string, db: Db = getDb()) {
  const mod = requireReviewer(viewer);
  if (!reason?.trim()) throw invalid("explanation_required");
  await db.transaction(async (tx) => {
    await setHidden(tx, kind, id, false, "");
    await tx.insert(moderationActions).values({ actorId: mod.id, targetKind: kind, targetId: id, action: "restore", reason: sanitizeDisplayText(reason.trim()) });
  });
}

export async function setBlock(viewer: Viewer | null, targetHandle: string, on: boolean, db: Db = getDb()) {
  const v = requireUser(viewer);
  const [target] = await db.select({ id: user.id }).from(user).where(sql`lower(${user.handle}) = lower(${targetHandle})`);
  if (!target) throw notFound();
  if (target.id === v.id) throw invalid("cannot_block_self");
  if (on) await db.insert(blocks).values({ blockerId: v.id, blockedId: target.id }).onConflictDoNothing();
  else await db.delete(blocks).where(and(eq(blocks.blockerId, v.id), eq(blocks.blockedId, target.id)));
}

export async function blockedIds(db: DbOrTx, viewerId: string): Promise<Set<string>> {
  const rows = await db.select({ id: blocks.blockedId }).from(blocks).where(eq(blocks.blockerId, viewerId));
  return new Set(rows.map((r) => r.id));
}

export async function isBlockedBy(db: DbOrTx, blockerId: string, blockedId: string): Promise<boolean> {
  const [r] = await db.select({ x: blocks.blockerId }).from(blocks).where(and(eq(blocks.blockerId, blockerId), eq(blocks.blockedId, blockedId)));
  return Boolean(r);
}

// ---------------------------------------------------------- manipulation ----

/** Many new accounts expressing opinions on one claim within minutes. */
export async function detectOpinionBurst(db: DbOrTx, claimId: string, claimVersionId: string) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(opinions)
    .innerJoin(user, eq(user.id, opinions.userId))
    .where(and(eq(opinions.claimVersionId, claimVersionId), gte(opinions.updatedAt, new Date(Date.now() - 10 * 60_000)), gte(user.createdAt, new Date(Date.now() - 7 * 86400_000))));
  if ((r?.n ?? 0) >= 10) {
    const hour = new Date().toISOString().slice(0, 13);
    await db
      .insert(manipulationFlags)
      .values({ kind: "coordinated_burst", claimId, details: { signal: "opinions_from_new_accounts", count: r?.n, windowMinutes: 10 }, dedupeKey: `burst:opinions:${claimVersionId}:${hour}` })
      .onConflictDoNothing();
  }
}

export async function detectVoteBurst(db: DbOrTx, challengeId: string) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int`, claimId: sql<string>`min(${challenges.claimId}::text)` })
    .from(challengeVotes)
    .innerJoin(user, eq(user.id, challengeVotes.userId))
    .innerJoin(challenges, eq(challenges.id, challengeVotes.challengeId))
    .where(and(eq(challengeVotes.challengeId, challengeId), gte(challengeVotes.createdAt, new Date(Date.now() - 10 * 60_000)), gte(user.createdAt, new Date(Date.now() - 7 * 86400_000))));
  if ((r?.n ?? 0) >= 10) {
    const hour = new Date().toISOString().slice(0, 13);
    await db
      .insert(manipulationFlags)
      .values({ kind: "coordinated_burst", claimId: r!.claimId, details: { signal: "challenge_votes_from_new_accounts", challengeId, count: r?.n, windowMinutes: 10 }, dedupeKey: `burst:votes:${challengeId}:${hour}` })
      .onConflictDoNothing();
  }
}

/** The same source submitted by several accounts on one claim within an hour. */
export async function detectDuplicateEvidence(db: DbOrTx, claimId: string, normalizedUrl: string) {
  const [r] = await db
    .select({ n: sql<number>`count(DISTINCT ${evidenceContributions.userId})::int` })
    .from(evidenceContributions)
    .where(and(eq(evidenceContributions.claimId, claimId), eq(evidenceContributions.normalizedUrl, normalizedUrl), gte(evidenceContributions.createdAt, new Date(Date.now() - 3600_000))));
  if ((r?.n ?? 0) >= 3) {
    await db
      .insert(manipulationFlags)
      .values({ kind: "duplicate_evidence", claimId, details: { normalizedUrl, accounts: r?.n }, dedupeKey: `dup:${claimId}:${normalizedUrl}:${new Date().toISOString().slice(0, 13)}` })
      .onConflictDoNothing();
  }
}

export async function reviewFlag(viewer: Viewer | null, flagId: string, finding: "confirmed" | "not_confirmed", note: string, db: Db = getDb()) {
  const reviewer = requireReviewer(viewer);
  if (!note?.trim() || note.trim().length < 10) throw invalid("explanation_required");
  return db.transaction(async (tx) => {
    const [f] = await tx.select().from(manipulationFlags).where(eq(manipulationFlags.id, flagId)).for("update");
    if (!f) throw notFound();
    if (f.status !== "open") throw conflict("flag_closed");
    if (f.subjectUserId === reviewer.id) throw forbidden("conflict_of_interest", { reasons: ["subject_of_flag"] });
    try {
      await tx.insert(manipulationReviews).values({ flagId, reviewerId: reviewer.id, finding, note: sanitizeDisplayText(note.trim()) });
    } catch (err) {
      if (pgCode(err) === "23505") throw conflict("already_reviewed");
      throw err;
    }
    const rows = await tx.select({ finding: manipulationReviews.finding }).from(manipulationReviews).where(eq(manipulationReviews.flagId, flagId));
    const confirmed = rows.filter((r) => r.finding === "confirmed").length;
    const rejected = rows.length - confirmed;
    let status: "open" | "confirmed" | "dismissed" = "open";
    if (confirmed >= 2) status = "confirmed";
    else if (rejected >= 2) status = "dismissed";
    if (status !== "open") {
      await tx.update(manipulationFlags).set({ status, resolvedAt: new Date(), resolutionNote: rows.length ? `${confirmed}/${rows.length}` : null }).where(eq(manipulationFlags.id, flagId));
    }
    return { status };
  });
}

/**
 * Suspends an account. Up to 7 days can be applied by one administrator as a temporary measure;
 * longer suspensions require a manipulation finding confirmed by two reviewers.
 */
export async function suspendUser(viewer: Viewer | null, userId: string, days: number, reason: string, confirmedFlagId?: string, db: Db = getDb()) {
  const admin = requireAdmin(viewer);
  if (!reason?.trim() || reason.trim().length < 10) throw invalid("explanation_required");
  if (!Number.isFinite(days) || days < 0 || days > 365) throw invalid("invalid_duration");
  if (userId === admin.id) throw invalid("cannot_suspend_self");
  if (days > 7) {
    if (!confirmedFlagId) throw invalid("long_suspension_needs_confirmed_finding");
    const [f] = await db.select().from(manipulationFlags).where(eq(manipulationFlags.id, confirmedFlagId));
    if (!f || f.status !== "confirmed" || f.subjectUserId !== userId) throw invalid("long_suspension_needs_confirmed_finding");
  }
  const [target] = await db.select({ role: user.role }).from(user).where(eq(user.id, userId));
  if (!target) throw notFound();
  if (target.role === "owner") throw forbidden("cannot_suspend_owner");
  await db.transaction(async (tx) => {
    await tx.update(user).set({ suspendedUntil: days === 0 ? null : new Date(Date.now() + days * 86400_000) }).where(eq(user.id, userId));
    await tx.insert(moderationActions).values({ actorId: admin.id, targetKind: "user", targetId: userId, action: days === 0 ? "unsuspend" : `suspend:${days}d`, reason: sanitizeDisplayText(reason.trim()) });
  });
}

export async function listFlags(db: DbOrTx, status: "open" | "all" = "open") {
  const where = status === "open" ? eq(manipulationFlags.status, "open") : undefined;
  return db.select().from(manipulationFlags).where(where).orderBy(desc(manipulationFlags.createdAt)).limit(200);
}

export function requireActiveForModeration(viewer: Viewer | null) {
  return requireActive(viewer);
}
