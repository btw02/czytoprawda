/** Reviewer queue: everything waiting for human judgement, with conflicts shown up front. */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { appeals, assertions, challenges, claims, evidenceContributions, manipulationFlags, reports, speakers, user } from "@/db/schema";
import { conflictReasons } from "./governance";

export async function reviewQueue(db: DbOrTx, reviewerId: string) {
  const needReview = await db.execute<{ claim_id: string; slug: string; wording: string; decision_status: string | null; reviews: number; reviewed_by_me: boolean; escalated: boolean; created_at: Date }>(sql`
    WITH cur AS (SELECT DISTINCT ON (claim_id) * FROM claim_versions ORDER BY claim_id, version_no DESC)
    SELECT c.id AS claim_id, c.slug, cur.wording, d.status AS decision_status,
           (SELECT count(*)::int FROM official_reviews r WHERE r.decision_id = d.id) AS reviews,
           EXISTS (SELECT 1 FROM official_reviews r WHERE r.decision_id = d.id AND r.reviewer_id = ${reviewerId}) AS reviewed_by_me,
           EXISTS (SELECT 1 FROM challenges ch WHERE ch.claim_version_id = cur.id AND ch.status = 'escalated') AS escalated,
           c.created_at
      FROM claims c
      JOIN cur ON cur.claim_id = c.id
      LEFT JOIN decisions d ON d.claim_version_id = cur.id AND d.status <> 'reversed'
     WHERE c.status = 'active' AND (d.id IS NULL OR d.status IN ('pending', 'single_review', 'split'))
     ORDER BY escalated DESC, (d.status = 'single_review') DESC NULLS LAST, c.created_at ASC
     LIMIT 100`);
  const withConflicts = [];
  for (const row of needReview.rows) withConflicts.push({ ...row, conflicts: await conflictReasons(db, reviewerId, row.claim_id) });

  const openAppeals = await db
    .select({ a: appeals, slug: claims.slug })
    .from(appeals)
    .innerJoin(claims, eq(claims.id, appeals.claimId))
    .where(eq(appeals.status, "open"))
    .orderBy(asc(appeals.createdAt));
  const appealsWithConflicts = [];
  for (const r of openAppeals) {
    appealsWithConflicts.push({ ...r.a, slug: r.slug, conflicts: await conflictReasons(db, reviewerId, r.a.claimId, { decisionId: r.a.decisionId, challengeId: r.a.challengeId }) });
  }

  const openChallenges = await db
    .select({ c: challenges, slug: claims.slug })
    .from(challenges)
    .innerJoin(claims, eq(claims.id, challenges.claimId))
    .where(inArray(challenges.status, ["open", "escalated"]))
    .orderBy(desc(challenges.status), desc(challenges.supportEligible))
    .limit(100);

  const pendingEvidence = await db
    .select({ e: evidenceContributions, slug: claims.slug, handle: user.handle })
    .from(evidenceContributions)
    .innerJoin(claims, eq(claims.id, evidenceContributions.claimId))
    .leftJoin(user, eq(user.id, evidenceContributions.userId))
    .where(and(inArray(evidenceContributions.status, ["pending", "duplicate"]), eq(evidenceContributions.hidden, false)))
    .orderBy(asc(evidenceContributions.createdAt))
    .limit(100);

  const pendingAssertions = await db
    .select({ a: assertions, slug: claims.slug, speaker: speakers.name, speakerKind: speakers.kind })
    .from(assertions)
    .innerJoin(claims, eq(claims.id, assertions.claimId))
    .innerJoin(speakers, eq(speakers.id, assertions.speakerId))
    .where(eq(assertions.status, "pending"))
    .orderBy(asc(assertions.createdAt))
    .limit(100);

  const openReports = await db.select().from(reports).where(eq(reports.status, "open")).orderBy(asc(reports.createdAt)).limit(100);
  const flags = await db.select().from(manipulationFlags).where(eq(manipulationFlags.status, "open")).orderBy(desc(manipulationFlags.createdAt)).limit(100);

  return {
    claims: withConflicts,
    appeals: appealsWithConflicts,
    challenges: openChallenges.map((r) => ({ ...r.c, slug: r.slug })),
    evidence: pendingEvidence.map((r) => ({ ...r.e, slug: r.slug, author: r.handle })),
    assertions: pendingAssertions.map((r) => ({ ...r.a, slug: r.slug, speaker: r.speaker, speakerKind: r.speakerKind })),
    reports: openReports,
    flags,
  };
}
