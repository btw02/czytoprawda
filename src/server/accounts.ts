/**
 * Account controls and the documented deletion behaviour (see /privacy):
 * deleted with the account — private research and its progress log, opinions, challenge votes,
 * bookmarks, notifications, blocks, sessions and credentials;
 * kept without the account link — published claims, accepted evidence (public sources),
 * challenges, official reviews (shown as "deleted account") and reputation history;
 * comment texts are erased and replaced by a placeholder; paid-usage records are kept without
 * the research text so spending stays accounted.
 */
import { eq, sql } from "drizzle-orm";
import { APIError } from "better-auth/api";
import type { DbOrTx } from "@/db/client";
import { challengeVotes, comments, officialReviews, roleEvents, speakers, user } from "@/db/schema";
import { sanitizeDisplayText } from "@/lib/text";
import { invalid } from "./errors";
import type { Viewer } from "./viewer";

export const DELETED_LABEL = "[konto usunięte / deleted account]";

export async function anonymizeBeforeDeletion(db: DbOrTx, userId: string): Promise<void> {
  const [u] = await db.select({ role: user.role }).from(user).where(eq(user.id, userId));
  if (u?.role === "owner") {
    throw new APIError("BAD_REQUEST", { message: "owner_cannot_delete", code: "OWNER_CANNOT_DELETE" });
  }
  await db.update(comments).set({ status: "deleted", body: "", sourceUrls: [] }).where(eq(comments.userId, userId));
  await db.update(officialReviews).set({ reviewerLabel: DELETED_LABEL }).where(eq(officialReviews.reviewerId, userId));
  await db.update(roleEvents).set({ handleSnapshot: DELETED_LABEL }).where(eq(roleEvents.userId, userId));
  await db.update(speakers).set({ name: DELETED_LABEL }).where(eq(speakers.userId, userId));
  // Keep open challenges' counters consistent once this account's votes disappear.
  const voted = await db.select({ id: challengeVotes.challengeId }).from(challengeVotes).where(eq(challengeVotes.userId, userId));
  await db.delete(challengeVotes).where(eq(challengeVotes.userId, userId));
  const ids = voted.map((v) => v.id);
  if (ids.length) {
    await db.execute(sql`
      UPDATE challenges c SET
        support_eligible = (SELECT count(*) FROM challenge_votes v WHERE v.challenge_id = c.id AND v.supports AND v.eligible),
        oppose_eligible  = (SELECT count(*) FROM challenge_votes v WHERE v.challenge_id = c.id AND NOT v.supports AND v.eligible),
        support_total    = (SELECT count(*) FROM challenge_votes v WHERE v.challenge_id = c.id AND v.supports),
        oppose_total     = (SELECT count(*) FROM challenge_votes v WHERE v.challenge_id = c.id AND NOT v.supports)
      WHERE c.id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND c.status = 'open'`);
  }
}

export async function updateProfile(db: DbOrTx, viewer: Viewer, input: { bio?: string | null; locale?: "pl" | "en" }) {
  const bio = input.bio === undefined ? undefined : input.bio === null ? null : sanitizeDisplayText(input.bio).trim().slice(0, 500);
  if (input.locale && input.locale !== "pl" && input.locale !== "en") throw invalid("invalid_locale");
  await db
    .update(user)
    .set({ ...(bio !== undefined ? { bio } : {}), ...(input.locale ? { locale: input.locale } : {}), updatedAt: new Date() })
    .where(eq(user.id, viewer.id));
}
