/** In-app notifications and the public chronological feed. Both are deduplicated in the database. */
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { bookmarks, notifications, publicEvents } from "@/db/schema";

export type NotificationKind =
  | "research_completed"
  | "research_needs_clarification"
  | "research_failed"
  | "claim_new_assessment"
  | "claim_new_version"
  | "claim_decision"
  | "claim_disputed"
  | "claim_appeal_resolved"
  | "claim_correction"
  | "evidence_decided"
  | "comment_reply"
  | "reviewer_invitation"
  | "role_changed"
  | "report_handled"
  | "challenge_closed";

export async function notify(
  db: DbOrTx,
  userId: string,
  kind: NotificationKind,
  dedupeKey: string,
  data: Record<string, unknown> = {},
  claimId: string | null = null,
): Promise<void> {
  await db.insert(notifications).values({ userId, kind, dedupeKey, data, claimId }).onConflictDoNothing();
}

/** Notifies every account that saved the check, except `exceptUserId`. */
export async function notifyBookmarkers(
  db: DbOrTx,
  claimId: string,
  kind: NotificationKind,
  dedupeKey: string,
  data: Record<string, unknown> = {},
  exceptUserId?: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO notifications (user_id, kind, claim_id, data, dedupe_key)
    SELECT b.user_id, ${kind}, ${claimId}, ${JSON.stringify(data)}::jsonb, ${dedupeKey}
      FROM bookmarks b
     WHERE b.claim_id = ${claimId} ${exceptUserId ? sql`AND b.user_id <> ${exceptUserId}` : sql``}
    ON CONFLICT (user_id, dedupe_key) DO NOTHING`);
}

export type PublicEventKind =
  | "claim_published"
  | "assessment_added"
  | "version_created"
  | "decision_confirmed"
  | "decision_disputed"
  | "appeal_resolved"
  | "correction_published";

export async function publicEvent(
  db: DbOrTx,
  kind: PublicEventKind,
  claimId: string,
  dedupeKey: string,
  data: Record<string, unknown> = {},
): Promise<void> {
  await db.insert(publicEvents).values({ kind, claimId, dedupeKey, data }).onConflictDoNothing();
}

export async function listNotifications(db: DbOrTx, userId: string, limit = 50) {
  return db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(limit);
}

export async function unreadCount(db: DbOrTx, userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return r?.n ?? 0;
}

export async function markRead(db: DbOrTx, userId: string, ids: string[] | "all"): Promise<void> {
  const where =
    ids === "all"
      ? and(eq(notifications.userId, userId), isNull(notifications.readAt))
      : and(eq(notifications.userId, userId), inArray(notifications.id, ids));
  await db.update(notifications).set({ readAt: new Date() }).where(where);
}

export async function setBookmark(db: DbOrTx, userId: string, claimId: string, on: boolean): Promise<void> {
  if (on) await db.insert(bookmarks).values({ userId, claimId }).onConflictDoNothing();
  else await db.delete(bookmarks).where(and(eq(bookmarks.userId, userId), eq(bookmarks.claimId, claimId)));
}
