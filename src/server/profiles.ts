/** Public profiles of accounts (pseudonyms) and of speakers/publishers with grades and history. */
import { and, desc, eq, sql } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { claims, evidenceContributions, officialReviews, roleEvents, speakers, user } from "@/db/schema";
import { speakerGrade, speakerReputationEvents } from "./governance";

export async function accountProfile(db: DbOrTx, handle: string) {
  const [u] = await db
    .select({ id: user.id, handle: user.handle, role: user.role, bio: user.bio, createdAt: user.createdAt, synthetic: user.synthetic })
    .from(user)
    .where(sql`lower(${user.handle}) = lower(${handle})`);
  if (!u) return null;
  const [speaker] = await db.select().from(speakers).where(eq(speakers.userId, u.id));
  const grade = speaker ? await speakerGrade(db, speaker.id) : null;
  const evidence = await db
    .select({ id: evidenceContributions.id, status: evidenceContributions.status, stance: evidenceContributions.stance, url: evidenceContributions.url, createdAt: evidenceContributions.createdAt, slug: claims.slug })
    .from(evidenceContributions)
    .innerJoin(claims, and(eq(claims.id, evidenceContributions.claimId), eq(claims.status, "active")))
    .where(and(eq(evidenceContributions.userId, u.id), eq(evidenceContributions.hidden, false)))
    .orderBy(desc(evidenceContributions.createdAt))
    .limit(100);
  const published = await db
    .select({ slug: claims.slug, createdAt: claims.createdAt, wording: sql<string>`(SELECT wording FROM claim_versions v WHERE v.claim_id = ${claims.id} ORDER BY version_no DESC LIMIT 1)` })
    .from(claims)
    .where(and(eq(claims.publisherId, u.id), eq(claims.status, "active")))
    .orderBy(desc(claims.createdAt))
    .limit(100);
  const reviews = await db
    .select({ id: officialReviews.id, outcome: officialReviews.outcome, appealVerdict: officialReviews.appealVerdict, createdAt: officialReviews.createdAt, slug: claims.slug })
    .from(officialReviews)
    .innerJoin(claims, eq(claims.id, officialReviews.claimId))
    .where(eq(officialReviews.reviewerId, u.id))
    .orderBy(desc(officialReviews.createdAt))
    .limit(100);
  const roles = await db.select().from(roleEvents).where(eq(roleEvents.userId, u.id)).orderBy(desc(roleEvents.createdAt));
  const accepted = evidence.filter((e) => e.status === "accepted");
  return {
    user: u,
    speaker: speaker ?? null,
    grade,
    evidence,
    acceptedEvidence: accepted.length,
    acceptedDistinctChecks: new Set(accepted.map((e) => e.slug)).size,
    published,
    reviews,
    roles,
  };
}

export async function speakerPage(db: DbOrTx, slug: string) {
  const [s] = await db.select().from(speakers).where(eq(speakers.slug, slug));
  if (!s) return null;
  const grade = await speakerGrade(db, s.id);
  const events = await speakerReputationEvents(db, s.id);
  return { speaker: s, grade, events };
}

export async function listSpeakers(db: DbOrTx) {
  return db
    .select({ slug: speakers.slug, name: speakers.name, kind: speakers.kind, synthetic: speakers.synthetic, assertions: sql<number>`(SELECT count(*)::int FROM assertions a WHERE a.speaker_id = ${speakers.id} AND a.status = 'verified')` })
    .from(speakers)
    .where(sql`${speakers.kind} <> 'account'`)
    .orderBy(speakers.name)
    .limit(500);
}
