/**
 * Official review, community challenges, independent appeals and reputation effects
 * (PLAN.md section 3).
 *
 * - Two unconflicted reviewers must agree before a decision is confirmed and affects grades.
 * - Reviewers cannot judge their own contributions or appeals against their own decisions.
 * - A challenge reaching the trial threshold escalates exactly once (row lock on the challenge):
 *   the decision becomes disputed, its reputation effects pause, and an independent appeal opens.
 * - Appeals resolve only when two reviewers outside the original decision agree; otherwise the
 *   case stays disputed and paused.
 * - Reputation events are an append-only ledger with idempotency keys; grades are computed from
 *   the current decision state, so reversals recalculate automatically.
 */
import { and, asc, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { getDb, type Db, type DbOrTx, type Tx } from "@/db/client";
import {
  appeals,
  assertions,
  challengeVotes,
  challenges,
  claimVersions,
  claims,
  corrections,
  decisionEvents,
  decisions,
  officialReviews,
  reputationEvents,
  speakers,
  type ReviewSource,
} from "@/db/schema";
import { challengeThresholdMet, gradeBand, POLICY } from "@/lib/policy";
import { sanitizeDisplayText } from "@/lib/text";
import { conflict, forbidden, invalid, notFound, pgCode } from "./errors";
import { notify, notifyBookmarkers, publicEvent, setBookmark } from "./notifications";
import { enforceRate } from "./ratelimit";
import { requireActive, requireReviewer, type Viewer } from "./viewer";
import { detectVoteBurst } from "./moderation";

export type Outcome = "supported" | "contradicted" | "misleading" | "insufficient" | "not_checkable";
const FACTUAL_OUTCOMES = new Set<Outcome>(["supported", "contradicted", "misleading"]);

// ------------------------------------------------------------------ helpers ----

export async function currentVersion(db: DbOrTx, claimId: string) {
  const [row] = await db
    .select({ claim: claims, version: claimVersions })
    .from(claims)
    .innerJoin(claimVersions, eq(claimVersions.claimId, claims.id))
    .where(eq(claims.id, claimId))
    .orderBy(desc(claimVersions.versionNo))
    .limit(1);
  if (!row) throw notFound("claim_not_found");
  return row;
}

export async function liveDecision(db: DbOrTx, claimVersionId: string) {
  const [d] = await db
    .select()
    .from(decisions)
    .where(and(eq(decisions.claimVersionId, claimVersionId), ne(decisions.status, "reversed")));
  return d ?? null;
}

async function decisionEvent(tx: DbOrTx, decisionId: string, event: string, fromStatus: string | null, toStatus: string | null, actorId: string | null, note?: string, appealId?: string) {
  await tx.insert(decisionEvents).values({ decisionId, event, fromStatus, toStatus, actorId, note: note ?? null, appealId: appealId ?? null });
}

function cleanSources(list: ReviewSource[] | undefined): ReviewSource[] {
  return (list ?? [])
    .map((s) => ({ url: s.url.trim(), ...(s.quote?.trim() ? { quote: sanitizeDisplayText(s.quote.trim()) } : {}), ...(s.note?.trim() ? { note: sanitizeDisplayText(s.note.trim()) } : {}) }))
    .filter((s) => /^https?:\/\//.test(s.url) || s.url.startsWith("fixture://"));
}

// ---------------------------------------------------------------- conflicts ----

export type ConflictReason =
  | "published_claim"
  | "asserting_speaker"
  | "added_assertion"
  | "evidence_contributor"
  | "challenge_creator"
  | "original_reviewer"
  | "challenge_voter";

/** Why a reviewer may not judge this claim (empty when unconflicted). */
export async function conflictReasons(db: DbOrTx, reviewerId: string, claimId: string, opts: { decisionId?: string; challengeId?: string | null } = {}): Promise<ConflictReason[]> {
  const res = await db.execute<{ reason: ConflictReason }>(sql`
    SELECT 'published_claim' AS reason FROM claims WHERE id = ${claimId} AND publisher_id = ${reviewerId}
    UNION SELECT 'asserting_speaker' FROM assertions a JOIN speakers s ON s.id = a.speaker_id WHERE a.claim_id = ${claimId} AND s.user_id = ${reviewerId}
    UNION SELECT 'added_assertion' FROM assertions WHERE claim_id = ${claimId} AND added_by = ${reviewerId}
    UNION SELECT 'evidence_contributor' FROM evidence_contributions WHERE claim_id = ${claimId} AND user_id = ${reviewerId}
    UNION SELECT 'challenge_creator' FROM challenges WHERE claim_id = ${claimId} AND created_by = ${reviewerId}
    ${opts.decisionId ? sql`UNION SELECT 'original_reviewer' FROM official_reviews WHERE decision_id = ${opts.decisionId} AND reviewer_id = ${reviewerId}` : sql``}
    ${opts.decisionId ? sql`UNION SELECT 'original_reviewer' FROM official_reviews r JOIN decisions d ON d.origin_appeal_id = r.appeal_id WHERE d.id = ${opts.decisionId} AND r.reviewer_id = ${reviewerId}` : sql``}
    ${opts.challengeId ? sql`UNION SELECT 'challenge_voter' FROM challenge_votes WHERE challenge_id = ${opts.challengeId} AND user_id = ${reviewerId}` : sql``}
  `);
  return res.rows.map((r) => r.reason);
}

async function assertUnconflicted(db: DbOrTx, reviewerId: string, claimId: string, opts: { decisionId?: string; challengeId?: string | null } = {}) {
  const reasons = await conflictReasons(db, reviewerId, claimId, opts);
  if (reasons.length) throw forbidden("conflict_of_interest", { reasons });
}

// --------------------------------------------------------------- reputation ----

function effectOf(polarity: string, outcome: Outcome | null): "accurate" | "inaccurate" | "excluded" {
  if (!outcome || !FACTUAL_OUTCOMES.has(outcome)) return "excluded";
  if (polarity === "affirms") return outcome === "supported" ? "accurate" : "inaccurate";
  // A denial is accurate when the claim is contradicted; denying a misleading claim is not graded.
  if (outcome === "contradicted") return "accurate";
  if (outcome === "supported") return "inaccurate";
  return "excluded";
}

async function recordReputation(tx: DbOrTx, decision: { id: string; claimVersionId: string; outcome: string | null }, kind: "applied" | "paused" | "resumed" | "reversed", scope: string, note?: string) {
  const list = await tx
    .select({ id: assertions.id, speakerId: assertions.speakerId, polarity: assertions.polarity })
    .from(assertions)
    .where(and(eq(assertions.claimVersionId, decision.claimVersionId), eq(assertions.status, "verified")));
  for (const a of list) {
    await tx
      .insert(reputationEvents)
      .values({
        speakerId: a.speakerId,
        assertionId: a.id,
        decisionId: decision.id,
        kind,
        effect: effectOf(a.polarity, decision.outcome as Outcome | null),
        note: note ?? null,
        idempotencyKey: `${decision.id}:${a.id}:${kind}:${scope}`,
      })
      .onConflictDoNothing();
  }
}

export type Grade = {
  band: ReturnType<typeof gradeBand>;
  eligible: number;
  supported: number;
  share: number | null;
  excludedUnresolved: number;
  excludedDisputed: number;
  excludedNonFactual: number;
  period: { from: string | null; to: string | null };
  topics: { topic: string; count: number }[];
  corrections: number;
  items: {
    claimSlug: string;
    wording: string;
    polarity: string;
    outcome: string | null;
    decisionStatus: string | null;
    effect: string;
    topic: string;
    confirmedAt: Date | null;
    corrected: boolean;
  }[];
};

/**
 * Reliability grade of a speaker: one entry per claim (repeats never multiply credit), only
 * confirmed decisions count, disputed ones are paused, unresolved and non-factual are excluded.
 */
export async function speakerGrade(db: DbOrTx, speakerId: string): Promise<Grade> {
  const rows = await db.execute<{
    claim_id: string; slug: string; wording: string; polarity: string; topic: string; outcome: string | null;
    status: string | null; confirmed_at: Date | null; corrected_at: Date | null; version_no: number;
  }>(sql`
    SELECT DISTINCT ON (a.claim_id)
           a.claim_id, c.slug, cv.wording, a.polarity, c.topic, d.outcome, d.status, d.confirmed_at, a.corrected_at, cv.version_no
      FROM assertions a
      JOIN claims c ON c.id = a.claim_id AND c.status = 'active'
      JOIN claim_versions cv ON cv.id = a.claim_version_id
      LEFT JOIN decisions d ON d.claim_version_id = a.claim_version_id AND d.status <> 'reversed'
     WHERE a.speaker_id = ${speakerId} AND a.status = 'verified'
     ORDER BY a.claim_id, (d.status = 'confirmed') DESC NULLS LAST, cv.version_no DESC`);
  let eligible = 0, supported = 0, unresolved = 0, disputed = 0, nonFactual = 0, correctionsCount = 0;
  const topics = new Map<string, number>();
  let from: Date | null = null, to: Date | null = null;
  const items: Grade["items"] = [];
  for (const r of rows.rows) {
    if (r.corrected_at) correctionsCount++;
    let effect: string;
    if (r.status === "disputed") {
      disputed++;
      effect = "paused";
    } else if (r.status !== "confirmed") {
      unresolved++;
      effect = "unresolved";
    } else {
      effect = effectOf(r.polarity, r.outcome as Outcome);
      if (effect === "excluded") nonFactual++;
      else {
        eligible++;
        if (effect === "accurate") supported++;
        topics.set(r.topic, (topics.get(r.topic) ?? 0) + 1);
        const at = r.confirmed_at ? new Date(r.confirmed_at) : null;
        if (at && (!from || at < from)) from = at;
        if (at && (!to || at > to)) to = at;
      }
    }
    items.push({ claimSlug: r.slug, wording: r.wording, polarity: r.polarity, outcome: r.outcome, decisionStatus: r.status, effect, topic: r.topic, confirmedAt: r.confirmed_at, corrected: Boolean(r.corrected_at) });
  }
  const band = gradeBand(eligible, supported);
  return {
    band,
    eligible,
    supported,
    share: band === "insufficient_history" ? null : supported / eligible,
    excludedUnresolved: unresolved,
    excludedDisputed: disputed,
    excludedNonFactual: nonFactual,
    period: { from: (from as Date | null)?.toISOString() ?? null, to: (to as Date | null)?.toISOString() ?? null },
    topics: [...topics].map(([topic, count]) => ({ topic, count })).sort((a, b) => b.count - a.count),
    corrections: correctionsCount,
    items,
  };
}

// ---------------------------------------------------------- initial reviews ----

export type ReviewForm = {
  outcome: Outcome;
  claimStatement: string;
  evidence: ReviewSource[];
  contraryEvidence: ReviewSource[];
  reasoning: string;
};

function checkForm(f: ReviewForm) {
  if (!f.claimStatement?.trim() || f.claimStatement.length > 2000) throw invalid("invalid_claim_statement");
  if (!f.reasoning?.trim() || f.reasoning.trim().length < 20 || f.reasoning.length > 10000) throw invalid("invalid_reasoning");
  if (FACTUAL_OUTCOMES.has(f.outcome) && cleanSources(f.evidence).length === 0) throw invalid("review_needs_evidence");
}

function tally(outcomes: string[]): { status: "single_review" | "split" | "confirmed"; outcome: string | null } {
  const counts = new Map<string, number>();
  for (const o of outcomes) counts.set(o, (counts.get(o) ?? 0) + 1);
  const agreed = [...counts].find(([, n]) => n >= POLICY.review.agreeingReviewersRequired);
  if (agreed) return { status: "confirmed", outcome: agreed[0] };
  if (outcomes.length === 1) return { status: "single_review", outcome: outcomes[0]! };
  return { status: "split", outcome: null };
}

export async function submitReview(viewer: Viewer | null, claimId: string, form: ReviewForm, db: Db = getDb()) {
  const reviewer = requireReviewer(viewer);
  checkForm(form);
  return db.transaction(async (tx) => {
    const { claim, version } = await currentVersion(tx, claimId);
    if (claim.status !== "active") throw conflict("claim_hidden");
    await tx.execute(sql`INSERT INTO decisions (claim_id, claim_version_id) VALUES (${claimId}, ${version.id})
                         ON CONFLICT (claim_version_id) WHERE status <> 'reversed' DO NOTHING`);
    const [decision] = await tx
      .select()
      .from(decisions)
      .where(and(eq(decisions.claimVersionId, version.id), ne(decisions.status, "reversed")))
      .for("update");
    if (!decision) throw conflict("decision_missing");
    if (decision.status === "confirmed" || decision.status === "disputed") throw conflict("decision_closed");
    await assertUnconflicted(tx, reviewer.id, claimId);
    try {
      await tx.insert(officialReviews).values({
        claimId,
        claimVersionId: version.id,
        decisionId: decision.id,
        reviewerId: reviewer.id,
        reviewerLabel: reviewer.handle,
        outcome: form.outcome,
        claimStatement: sanitizeDisplayText(form.claimStatement.trim()),
        evidence: cleanSources(form.evidence),
        contraryEvidence: cleanSources(form.contraryEvidence),
        reasoning: sanitizeDisplayText(form.reasoning.trim()),
      });
    } catch (err) {
      if (pgCode(err) === "23505") throw conflict("already_reviewed");
      throw err;
    }
    const reviews = await tx.select({ outcome: officialReviews.outcome }).from(officialReviews).where(eq(officialReviews.decisionId, decision.id));
    const next = tally(reviews.map((r) => r.outcome));
    if (next.status !== decision.status || next.outcome !== decision.outcome) {
      await tx
        .update(decisions)
        .set({ status: next.status, outcome: next.outcome, confirmedAt: next.status === "confirmed" ? new Date() : null, updatedAt: new Date() })
        .where(eq(decisions.id, decision.id));
      await decisionEvent(tx, decision.id, "review_added", decision.status, next.status, reviewer.id);
    } else {
      await decisionEvent(tx, decision.id, "review_added", decision.status, decision.status, reviewer.id);
    }
    if (next.status === "confirmed") {
      const confirmed = { id: decision.id, claimVersionId: version.id, outcome: next.outcome };
      await recordReputation(tx, confirmed, "applied", "initial");
      await publicEvent(tx, "decision_confirmed", claimId, `decision:${decision.id}:confirmed`, { outcome: next.outcome });
      await notifyBookmarkers(tx, claimId, "claim_decision", `decision:${decision.id}:confirmed`, { outcome: next.outcome }, reviewer.id);
      // Escalated review requests on an unconfirmed decision are answered by the confirmed decision.
      await tx
        .update(challenges)
        .set({ status: "resolved", closedAt: new Date(), closedNote: "decision_confirmed" })
        .where(and(eq(challenges.claimVersionId, version.id), eq(challenges.status, "escalated"), sql`NOT EXISTS (SELECT 1 FROM appeals ap WHERE ap.challenge_id = ${challenges.id})`));
    }
    return { decisionId: decision.id, status: next.status, outcome: next.outcome };
  });
}

// -------------------------------------------------------------- challenges ----

/** Trial eligibility rule for counting toward automatic escalation. */
export async function isEligible(db: DbOrTx, userId: string): Promise<boolean> {
  const { minAccountAgeDays, minAcceptedEvidence, minDistinctChecks } = POLICY.eligibility;
  const res = await db.execute<{ eligible: boolean }>(sql`
    SELECT (
      (u.email_verified
        AND u.created_at <= now() - make_interval(days => ${minAccountAgeDays})
        AND (SELECT count(*) FROM evidence_contributions e WHERE e.user_id = u.id AND e.status = 'accepted') >= ${minAcceptedEvidence}
        AND (SELECT count(DISTINCT claim_id) FROM evidence_contributions e WHERE e.user_id = u.id AND e.status = 'accepted') >= ${minDistinctChecks})
      OR EXISTS (SELECT 1 FROM identity_verifications iv WHERE iv.user_id = u.id AND iv.status = 'approved')
    ) AND (u.suspended_until IS NULL OR u.suspended_until < now()) AS eligible
    FROM "user" u WHERE u.id = ${userId}`);
  return Boolean(res.rows[0]?.eligible);
}

export type ChallengeInput = { explanation: string; evidence: ReviewSource[] };

export async function createChallenge(viewer: Viewer | null, claimId: string, input: ChallengeInput, db: Db = getDb()) {
  const v = requireActive(viewer);
  const explanation = sanitizeDisplayText(input.explanation ?? "").trim();
  const evidence = cleanSources(input.evidence);
  if (explanation.length < 30 || explanation.length > 5000) throw invalid("challenge_needs_explanation");
  if (evidence.length === 0) throw invalid("challenge_needs_evidence");
  await enforceRate(db, v.id, "challenge_create");
  return db.transaction(async (tx) => {
    const { claim, version } = await currentVersion(tx, claimId);
    if (claim.status !== "active") throw conflict("claim_hidden");
    const decision = await liveDecision(tx, version.id);
    if (decision) {
      const [openAppeal] = await tx.select({ id: appeals.id }).from(appeals).where(and(eq(appeals.decisionId, decision.id), eq(appeals.status, "open")));
      if (openAppeal) throw conflict("appeal_already_open");
    }
    const [c] = await tx
      .insert(challenges)
      .values({ claimId, claimVersionId: version.id, decisionId: decision?.id ?? null, createdBy: v.id, explanation, evidence })
      .returning();
    await setBookmark(tx, v.id, claimId, true);
    return c!;
  }).then(async (c) => {
    await voteChallenge(v, c.id, true, db);
    return c;
  });
}

export async function voteChallenge(viewer: Viewer | null, challengeId: string, supports: boolean, db: Db = getDb()) {
  const v = requireActive(viewer);
  await enforceRate(db, v.id, "challenge_vote");
  const result = await db.transaction(async (tx) => {
    const [c] = await tx.select().from(challenges).where(eq(challenges.id, challengeId)).for("update");
    if (!c) throw notFound();
    if (c.status !== "open") throw conflict("challenge_closed");
    const eligible = await isEligible(tx, v.id);
    await tx
      .insert(challengeVotes)
      .values({ challengeId, userId: v.id, supports, eligible })
      .onConflictDoUpdate({ target: [challengeVotes.challengeId, challengeVotes.userId], set: { supports, eligible } });
    const counts = await recount(tx, challengeId);
    let escalated = false;
    if (challengeThresholdMet(counts.supportEligible, counts.opposeEligible)) {
      await escalate(tx, c, "community_escalation", null, null);
      escalated = true;
    }
    return { ...counts, eligible, escalated };
  });
  await detectVoteBurst(db, challengeId);
  return result;
}

async function recount(tx: DbOrTx, challengeId: string) {
  const [r] = await tx
    .select({
      supportEligible: sql<number>`count(*) FILTER (WHERE supports AND eligible)::int`,
      opposeEligible: sql<number>`count(*) FILTER (WHERE NOT supports AND eligible)::int`,
      supportTotal: sql<number>`count(*) FILTER (WHERE supports)::int`,
      opposeTotal: sql<number>`count(*) FILTER (WHERE NOT supports)::int`,
    })
    .from(challengeVotes)
    .where(eq(challengeVotes.challengeId, challengeId));
  const counts = { supportEligible: r?.supportEligible ?? 0, opposeEligible: r?.opposeEligible ?? 0, supportTotal: r?.supportTotal ?? 0, opposeTotal: r?.opposeTotal ?? 0 };
  await tx.update(challenges).set(counts).where(eq(challenges.id, challengeId));
  return counts;
}

/** Must run inside a transaction holding the challenge row lock. */
async function escalate(tx: Tx, c: typeof challenges.$inferSelect, origin: "community_escalation" | "reviewer_opened", actorId: string | null, note: string | null) {
  await tx.update(challenges).set({ status: "escalated", escalatedAt: new Date() }).where(eq(challenges.id, c.id));
  let appealId: string | null = null;
  if (c.decisionId) {
    const [d] = await tx.select().from(decisions).where(eq(decisions.id, c.decisionId)).for("update");
    if (d && d.status === "confirmed") {
      await tx.update(decisions).set({ status: "disputed", updatedAt: new Date() }).where(eq(decisions.id, d.id));
      const [a] = await tx
        .insert(appeals)
        .values({ claimId: c.claimId, decisionId: d.id, challengeId: c.id, origin, openedBy: actorId, reason: note ?? c.explanation })
        .onConflictDoNothing()
        .returning({ id: appeals.id });
      appealId = a?.id ?? null;
      await decisionEvent(tx, d.id, origin === "community_escalation" ? "community_escalation" : "appeal_opened", "confirmed", "disputed", actorId, note ?? undefined, appealId ?? undefined);
      await recordReputation(tx, d, "paused", `challenge-${c.id}`);
      await publicEvent(tx, "decision_disputed", c.claimId, `decision:${d.id}:disputed:${c.id}`, { challengeId: c.id });
      await notifyBookmarkers(tx, c.claimId, "claim_disputed", `decision:${d.id}:disputed:${c.id}`, { challengeId: c.id });
    }
  }
  return appealId;
}

/** A reviewer outside the decision opens independent review for strong minority evidence. */
export async function openAppeal(viewer: Viewer | null, challengeId: string, note: string, db: Db = getDb()) {
  const reviewer = requireReviewer(viewer);
  if (!note?.trim() || note.trim().length < 20) throw invalid("explanation_required");
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(challenges).where(eq(challenges.id, challengeId)).for("update");
    if (!c) throw notFound();
    if (c.status !== "open") throw conflict("challenge_closed");
    if (!c.decisionId) throw conflict("no_decision_to_appeal");
    const d = await liveDecision(tx, c.claimVersionId);
    if (!d || d.id !== c.decisionId || d.status !== "confirmed") throw conflict("decision_not_confirmed");
    await assertUnconflicted(tx, reviewer.id, c.claimId, { decisionId: d.id, challengeId: c.id });
    const appealId = await escalate(tx, c, "reviewer_opened", reviewer.id, sanitizeDisplayText(note.trim()));
    return { appealId };
  });
}

export async function closeChallenge(viewer: Viewer | null, challengeId: string, outcome: "rejected" | "resolved", note: string, db: Db = getDb()) {
  const reviewer = requireReviewer(viewer);
  if (!note?.trim() || note.trim().length < 20) throw invalid("explanation_required");
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(challenges).where(eq(challenges.id, challengeId)).for("update");
    if (!c) throw notFound();
    if (c.status === "escalated" && outcome === "rejected") throw conflict("escalated_challenge_cannot_be_rejected");
    if (c.status !== "open" && c.status !== "escalated") throw conflict("challenge_closed");
    const [appeal] = await tx.select().from(appeals).where(eq(appeals.challengeId, c.id));
    if (appeal) throw conflict("resolve_through_appeal");
    await assertUnconflicted(tx, reviewer.id, c.claimId, { decisionId: c.decisionId ?? undefined, challengeId: c.id });
    await tx.update(challenges).set({ status: outcome, closedAt: new Date(), closedBy: reviewer.id, closedNote: sanitizeDisplayText(note.trim()) }).where(eq(challenges.id, c.id));
    if (c.createdBy) await notify(tx, c.createdBy, "challenge_closed", `challenge:${c.id}:closed`, { challengeId: c.id, outcome }, c.claimId);
  });
}

// ------------------------------------------------------------------ appeals ----

export type AppealReviewForm = ReviewForm & { verdict: "uphold" | "overturn" };

export async function submitAppealReview(viewer: Viewer | null, appealId: string, form: AppealReviewForm, db: Db = getDb()) {
  const reviewer = requireReviewer(viewer);
  checkForm(form);
  if (form.verdict !== "uphold" && form.verdict !== "overturn") throw invalid("invalid_verdict");
  return db.transaction(async (tx) => {
    const [appeal] = await tx.select().from(appeals).where(eq(appeals.id, appealId)).for("update");
    if (!appeal) throw notFound();
    if (appeal.status !== "open") throw conflict("appeal_closed");
    const [d] = await tx.select().from(decisions).where(eq(decisions.id, appeal.decisionId)).for("update");
    if (!d || d.status !== "disputed") throw conflict("decision_not_disputed");
    await assertUnconflicted(tx, reviewer.id, appeal.claimId, { decisionId: d.id, challengeId: appeal.challengeId });
    if (form.verdict === "uphold" && form.outcome !== d.outcome) throw invalid("uphold_must_keep_outcome");
    if (form.verdict === "overturn" && form.outcome === d.outcome) throw invalid("overturn_must_change_outcome");
    try {
      await tx.insert(officialReviews).values({
        claimId: appeal.claimId,
        claimVersionId: d.claimVersionId,
        appealId: appeal.id,
        reviewerId: reviewer.id,
        reviewerLabel: reviewer.handle,
        outcome: form.outcome,
        claimStatement: sanitizeDisplayText(form.claimStatement.trim()),
        evidence: cleanSources(form.evidence),
        contraryEvidence: cleanSources(form.contraryEvidence),
        reasoning: sanitizeDisplayText(form.reasoning.trim()),
        appealVerdict: form.verdict,
      });
    } catch (err) {
      if (pgCode(err) === "23505") throw conflict("already_reviewed");
      throw err;
    }
    await decisionEvent(tx, d.id, "appeal_review_added", d.status, d.status, reviewer.id, undefined, appeal.id);
    const reviews = await tx.select().from(officialReviews).where(eq(officialReviews.appealId, appeal.id));
    const keyOf = (r: { appealVerdict: string | null; outcome: string }) => (r.appealVerdict === "uphold" ? "uphold" : `overturn:${r.outcome}`);
    const t = tally(reviews.map(keyOf));
    if (t.status !== "confirmed") return { status: "open" as const, reviews: reviews.length };

    const reasoningSummary = reviews.filter((r) => keyOf(r) === t.outcome).map((r) => `${r.reviewerLabel}: ${r.reasoning}`).join("\n\n");
    if (t.outcome === "uphold") {
      await tx.update(decisions).set({ status: "confirmed", updatedAt: new Date() }).where(eq(decisions.id, d.id));
      await tx.update(appeals).set({ status: "upheld", resolvedAt: new Date(), resolutionNote: reasoningSummary }).where(eq(appeals.id, appeal.id));
      await decisionEvent(tx, d.id, "appeal_upheld", "disputed", "confirmed", reviewer.id, undefined, appeal.id);
      await recordReputation(tx, d, "resumed", `appeal-${appeal.id}`);
    } else {
      const newOutcome = t.outcome!.slice("overturn:".length);
      await tx.update(decisions).set({ status: "reversed", updatedAt: new Date() }).where(eq(decisions.id, d.id));
      await decisionEvent(tx, d.id, "appeal_overturned", "disputed", "reversed", reviewer.id, undefined, appeal.id);
      await recordReputation(tx, d, "reversed", `appeal-${appeal.id}`);
      const [nd] = await tx
        .insert(decisions)
        .values({ claimId: appeal.claimId, claimVersionId: d.claimVersionId, round: d.round + 1, originAppealId: appeal.id, status: "confirmed", outcome: newOutcome, confirmedAt: new Date() })
        .returning();
      await decisionEvent(tx, nd!.id, "created_by_appeal", null, "confirmed", reviewer.id, undefined, appeal.id);
      await recordReputation(tx, nd!, "applied", `appeal-${appeal.id}`);
      await tx.update(appeals).set({ status: "overturned", resolvedAt: new Date(), resolutionNote: reasoningSummary, resultingDecisionId: nd!.id }).where(eq(appeals.id, appeal.id));
      await tx
        .insert(corrections)
        .values({
          claimId: appeal.claimId,
          kind: "decision_reversal",
          explanation: reasoningSummary,
          createdBy: reviewer.id,
          related: { appealId: appeal.id, reversedDecisionId: d.id, newDecisionId: nd!.id, from: d.outcome, to: newOutcome },
          dedupeKey: `reversal:${appeal.id}`,
        })
        .onConflictDoNothing();
      await publicEvent(tx, "correction_published", appeal.claimId, `correction:reversal:${appeal.id}`, { from: d.outcome, to: newOutcome });
    }
    if (appeal.challengeId) {
      await tx.update(challenges).set({ status: "resolved", closedAt: new Date(), closedNote: t.outcome === "uphold" ? "appeal_upheld" : "appeal_overturned" }).where(eq(challenges.id, appeal.challengeId));
      const [c] = await tx.select({ createdBy: challenges.createdBy }).from(challenges).where(eq(challenges.id, appeal.challengeId));
      if (c?.createdBy) await notify(tx, c.createdBy, "challenge_closed", `appeal:${appeal.id}:resolved`, { appealId: appeal.id }, appeal.claimId);
    }
    await publicEvent(tx, "appeal_resolved", appeal.claimId, `appeal:${appeal.id}:resolved`, { result: t.outcome === "uphold" ? "upheld" : "overturned" });
    await notifyBookmarkers(tx, appeal.claimId, "claim_appeal_resolved", `appeal:${appeal.id}:resolved`, { result: t.outcome === "uphold" ? "upheld" : "overturned" });
    return { status: t.outcome === "uphold" ? ("upheld" as const) : ("overturned" as const), reviews: reviews.length };
  });
}

// --------------------------------------------------------------- assertions ----

export async function findOrCreateSpeaker(tx: DbOrTx, kind: "person" | "publisher" | "organisation", name: string, createdBy: string) {
  const clean = sanitizeDisplayText(name).trim().slice(0, 200);
  if (clean.length < 2) throw invalid("invalid_speaker");
  const { slugify } = await import("@/lib/text");
  const slug = `${kind === "publisher" ? "m" : kind === "organisation" ? "o" : "p"}-${slugify(clean)}`;
  await tx.insert(speakers).values({ kind, name: clean, slug, createdBy }).onConflictDoNothing();
  const [s] = await tx.select().from(speakers).where(eq(speakers.slug, slug));
  return s!;
}

export async function accountSpeaker(tx: DbOrTx, v: Viewer) {
  await tx.insert(speakers).values({ kind: "account", userId: v.id, name: v.handle, slug: `u-${v.id.toLowerCase()}`, createdBy: v.id, synthetic: v.synthetic }).onConflictDoNothing();
  const [s] = await tx.select().from(speakers).where(eq(speakers.userId, v.id));
  return s!;
}

export type AssertionInput = {
  speakerKind: "self" | "person" | "publisher" | "organisation";
  speakerName?: string;
  polarity: "affirms" | "denies";
  quote: string;
  sourceUrl: string;
  assertedOn?: string | null;
};

/**
 * Records an explicit assertion of the claim's current wording. Quoting or asking is not
 * asserting, so assertions are always recorded separately and explicitly. Assertions by third
 * parties count toward grades only after an unconflicted reviewer verifies the attribution;
 * an account's own explicit assertion is verified by its author's act.
 */
export async function addAssertion(viewer: Viewer | null, claimId: string, input: AssertionInput, db: Db = getDb()) {
  const v = requireActive(viewer);
  const quote = sanitizeDisplayText(input.quote ?? "").trim();
  if (quote.length < 5 || quote.length > 2000) throw invalid("invalid_quote");
  if (!/^https?:\/\//.test(input.sourceUrl ?? "") && !(input.speakerKind === "self")) throw invalid("invalid_url");
  await enforceRate(db, v.id, "assertion");
  return db.transaction(async (tx) => {
    const { claim, version } = await currentVersion(tx, claimId);
    if (claim.status !== "active") throw conflict("claim_hidden");
    const self = input.speakerKind === "self";
    const speaker = self ? await accountSpeaker(tx, v) : await findOrCreateSpeaker(tx, input.speakerKind as "person", input.speakerName ?? "", v.id);
    const [a] = await tx
      .insert(assertions)
      .values({
        claimId,
        claimVersionId: version.id,
        speakerId: speaker.id,
        polarity: input.polarity === "denies" ? "denies" : "affirms",
        status: self ? "verified" : "pending",
        addedBy: v.id,
        verifiedAt: self ? new Date() : null,
      })
      .onConflictDoNothing()
      .returning();
    const assertion = a ?? (await tx.select().from(assertions).where(and(eq(assertions.speakerId, speaker.id), eq(assertions.claimVersionId, version.id))))[0]!;
    const { assertionSources } = await import("@/db/schema");
    await tx.insert(assertionSources).values({ assertionId: assertion.id, quote, sourceUrl: input.sourceUrl || `${claim.slug}`, assertedOn: input.assertedOn || null, addedBy: v.id });
    if (a && self) {
      const d = await liveDecision(tx, version.id);
      if (d?.status === "confirmed") await recordReputation(tx, d, "applied", "late-assertion");
    }
    return { assertion, speaker, repeated: !a };
  });
}

export async function verifyAssertion(viewer: Viewer | null, assertionId: string, verdict: "verified" | "rejected", note: string, db: Db = getDb()) {
  const reviewer = requireReviewer(viewer);
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(assertions).where(eq(assertions.id, assertionId)).for("update");
    if (!a) throw notFound();
    if (a.status !== "pending" && !(a.status === "verified" && verdict === "rejected")) throw conflict("assertion_already_decided");
    const [sp] = await tx.select().from(speakers).where(eq(speakers.id, a.speakerId));
    if (a.addedBy === reviewer.id || sp?.userId === reviewer.id) throw forbidden("conflict_of_interest", { reasons: ["added_assertion"] });
    await tx.update(assertions).set({ status: verdict, verifiedBy: reviewer.id, verifiedAt: new Date() }).where(eq(assertions.id, a.id));
    if (verdict === "rejected" && a.status === "verified") {
      await tx.insert(corrections).values({ claimId: a.claimId, kind: "attribution", explanation: sanitizeDisplayText(note || "attribution withdrawn"), createdBy: reviewer.id, related: { assertionId: a.id } });
    }
    const d = await liveDecision(tx, a.claimVersionId);
    if (verdict === "verified" && d?.status === "confirmed") await recordReputation(tx, d, "applied", "late-assertion");
  });
}

/** The speaker corrected their statement: history is preserved and the correction recorded. */
export async function recordSpeakerCorrection(viewer: Viewer | null, assertionId: string, note: string, sourceUrl: string, db: Db = getDb()) {
  const reviewer = requireReviewer(viewer);
  if (!note?.trim() || note.trim().length < 10) throw invalid("explanation_required");
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(assertions).where(eq(assertions.id, assertionId)).for("update");
    if (!a) throw notFound();
    await tx.update(assertions).set({ correctedAt: new Date(), correctionNote: sanitizeDisplayText(note.trim()) }).where(eq(assertions.id, a.id));
    await tx.insert(corrections).values({ claimId: a.claimId, kind: "speaker_correction", explanation: sanitizeDisplayText(note.trim()), createdBy: reviewer.id, related: { assertionId: a.id, sourceUrl } });
    await publicEvent(tx, "correction_published", a.claimId, `correction:speaker:${a.id}`, {});
  });
}

// ----------------------------------------------------------------- queries ----

export async function decisionHistory(db: DbOrTx, claimId: string) {
  const ds = await db.select().from(decisions).where(eq(decisions.claimId, claimId)).orderBy(asc(decisions.createdAt));
  const ids = ds.map((d) => d.id);
  const reviews = await db.select().from(officialReviews).where(eq(officialReviews.claimId, claimId)).orderBy(asc(officialReviews.createdAt));
  const events = ids.length ? await db.select().from(decisionEvents).where(inArray(decisionEvents.decisionId, ids)).orderBy(asc(decisionEvents.id)) : [];
  const appealRows = await db.select().from(appeals).where(eq(appeals.claimId, claimId)).orderBy(asc(appeals.createdAt));
  return { decisions: ds, reviews, events, appeals: appealRows };
}

export async function speakerReputationEvents(db: DbOrTx, speakerId: string) {
  return db
    .select({ e: reputationEvents, slug: claims.slug })
    .from(reputationEvents)
    .innerJoin(assertions, eq(assertions.id, reputationEvents.assertionId))
    .innerJoin(claims, eq(claims.id, assertions.claimId))
    .where(eq(reputationEvents.speakerId, speakerId))
    .orderBy(desc(reputationEvents.id))
    .limit(200);
}

export async function reviewerActivity(db: DbOrTx, userId: string) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(officialReviews)
    .where(and(eq(officialReviews.reviewerId, userId), isNotNull(officialReviews.claimId)));
  return r?.n ?? 0;
}
