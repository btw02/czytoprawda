/**
 * Explicit publication of private research (PLAN.md "Publication").
 * Only the interpreted claim, the validated assessment and its cited sources become public.
 * The original private input, cost, progress log and account details stay private.
 * Publication is idempotent: repeating it (or recovering after a crash) returns the same claim.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { assessmentCitations, assessments, claimVersions, claims, documents, researchRequests } from "@/db/schema";
import { randomSlug } from "@/lib/text";
import { conflict, forbidden, invalid, notFound } from "./errors";
import { addAssertion, type AssertionInput } from "./governance";
import { notifyBookmarkers, publicEvent, setBookmark } from "./notifications";
import { TOPICS } from "@/worker/provider/types";
import { assertCanAdmit } from "./budget";
import { submitResearch, maxResearchCost } from "./research/service";
import { isReviewerRole, requireActive, type Viewer } from "./viewer";

async function ownedCompleted(db: Db, viewer: Viewer, researchId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(researchId)) throw notFound();
  const [r] = await db.select().from(researchRequests).where(and(eq(researchRequests.id, researchId), eq(researchRequests.ownerId, viewer.id)));
  if (!r) throw notFound();
  if (r.status !== "completed") throw conflict("research_not_completed");
  const [a] = await db.select().from(assessments).where(eq(assessments.researchId, researchId));
  if (!a) throw conflict("research_without_assessment");
  return { research: r, assessment: a };
}

/** Exactly what would become public, for the preview step. */
export async function publicationPreview(viewer: Viewer, researchId: string, db: Db = getDb()) {
  const { research, assessment } = await ownedCompleted(db, viewer, researchId);
  const citations = await db
    .select({ quote: assessmentCitations.quote, stance: assessmentCitations.stance, translation: assessmentCitations.translation, url: documents.finalUrl, title: documents.title, siteName: documents.siteName })
    .from(assessmentCitations)
    .innerJoin(documents, eq(documents.id, assessmentCitations.documentId))
    .where(eq(assessmentCitations.assessmentId, assessment.id));
  const interpretation = research.interpretation as { topic?: string; time_period?: string; explicit_assertion?: { present: boolean; speaker: string; quote: string } } | null;
  return {
    claim: assessment.claimText,
    timePeriod: interpretation?.time_period ?? "",
    suggestedTopic: interpretation?.topic && (TOPICS as readonly string[]).includes(interpretation.topic) ? interpretation.topic : "other",
    explicitAssertion: interpretation?.explicit_assertion?.present ? interpretation.explicit_assertion : null,
    outcome: assessment.outcome,
    summary: assessment.summary,
    reasoning: assessment.reasoning,
    limitations: assessment.limitations,
    asOf: assessment.asOf,
    synthetic: assessment.synthetic,
    citations,
    refreshOfClaimId: research.refreshOfClaimId,
    alreadyPublished: Boolean(assessment.claimVersionId),
  };
}

export type PublishInput = { topic: string; assertion?: AssertionInput | null };

export async function publishResearch(viewer: Viewer | null, researchId: string, input: PublishInput, db: Db = getDb()) {
  const v = requireActive(viewer);
  if (!(TOPICS as readonly string[]).includes(input.topic)) throw invalid("invalid_topic");
  const { research, assessment } = await ownedCompleted(db, v, researchId);

  if (research.refreshOfClaimId) return publishRefresh(db, v, research.refreshOfClaimId, assessment.id);

  const interpretation = research.interpretation as { time_period?: string } | null;
  const result = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(claims)
      .values({ slug: randomSlug(), publisherId: v.id, sourceResearchId: research.id, publicationKey: `research:${research.id}`, topic: input.topic, synthetic: research.synthetic || assessment.synthetic })
      .onConflictDoNothing({ target: claims.publicationKey })
      .returning();
    if (!created) {
      const [existing] = await tx.select().from(claims).where(eq(claims.publicationKey, `research:${research.id}`));
      return { claim: existing!, created: false };
    }
    const [version] = await tx
      .insert(claimVersions)
      .values({ claimId: created.id, versionNo: 1, wording: assessment.claimText, timePeriod: interpretation?.time_period || null, createdBy: v.id })
      .returning();
    await tx.update(assessments).set({ claimVersionId: version!.id, versionNo: 1 }).where(eq(assessments.id, assessment.id));
    await setBookmark(tx, v.id, created.id, true);
    await publicEvent(tx, "claim_published", created.id, `claim:${created.id}:published`, { outcome: assessment.outcome });
    return { claim: created, created: true };
  });
  if (result.created && input.assertion) await addAssertion(v, result.claim.id, input.assertion, db);
  return result;
}

/** A refreshed investigation of a public claim becomes its next assessment version. */
async function publishRefresh(db: Db, v: Viewer, claimId: string, assessmentId: string) {
  return db.transaction(async (tx) => {
    const [claim] = await tx.select().from(claims).where(eq(claims.id, claimId)).for("update");
    if (!claim) throw notFound("claim_not_found");
    if (claim.publisherId !== v.id && !isReviewerRole(v.role)) throw forbidden("refresh_not_allowed");
    const [a] = await tx.select().from(assessments).where(eq(assessments.id, assessmentId)).for("update");
    if (a!.claimVersionId) return { claim, created: false };
    const [version] = await tx.select().from(claimVersions).where(eq(claimVersions.claimId, claimId)).orderBy(desc(claimVersions.versionNo)).limit(1);
    const [{ next }] = (await tx.execute<{ next: number }>(sql`SELECT coalesce(max(version_no), 0) + 1 AS next FROM assessments WHERE claim_version_id = ${version!.id}`)).rows as [{ next: number }];
    await tx.update(assessments).set({ claimVersionId: version!.id, versionNo: next }).where(eq(assessments.id, assessmentId));
    await publicEvent(tx, "assessment_added", claimId, `assessment:${assessmentId}`, { versionNo: next });
    await notifyBookmarkers(tx, claimId, "claim_new_assessment", `assessment:${assessmentId}`, { versionNo: next }, v.id);
    return { claim, created: false };
  });
}

/** Starts a refresh of a public claim's evidence (explicit and paid; never automatic). */
export async function requestRefresh(viewer: Viewer | null, claimId: string, idempotencyKey: string, db: Db = getDb()) {
  const v = requireActive(viewer);
  const [claim] = await db.select().from(claims).where(eq(claims.id, claimId));
  if (!claim) throw notFound("claim_not_found");
  if (claim.publisherId !== v.id && !isReviewerRole(v.role)) throw forbidden("refresh_not_allowed");
  const [version] = await db.select().from(claimVersions).where(eq(claimVersions.claimId, claimId)).orderBy(desc(claimVersions.versionNo)).limit(1);
  await assertCanAdmit(db, maxResearchCost());
  return submitResearch(v, { kind: "statement", text: version!.wording, idempotencyKey, refresh: true, refreshOfClaimId: claimId }, db);
}
