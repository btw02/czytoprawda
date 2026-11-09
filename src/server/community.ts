/**
 * Community participation: opinions (one current opinion per account per claim version),
 * sourced comments and evidence contributions. Opinions never change grades or decisions.
 */
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { getDb, type Db, type DbOrTx } from "@/db/client";
import { claims, comments, documents, evidenceContributions, opinions, user } from "@/db/schema";
import { POLICY } from "@/lib/policy";
import { extractUrls, independenceGroups, normalizeUrl, sanitizeDisplayText } from "@/lib/text";
import { conflict, forbidden, invalid, notFound, pgCode } from "./errors";
import { currentVersion } from "./governance";
import { enqueueInTx, QUEUES } from "./jobs";
import { detectDuplicateEvidence, detectOpinionBurst, isBlockedBy } from "./moderation";
import { notify, setBookmark } from "./notifications";
import { enforceRate } from "./ratelimit";
import { requireActive, requireReviewer, type Viewer } from "./viewer";

export const STANCES = ["supported", "contradicted", "misleading", "insufficient", "unsure"] as const;
export type Stance = (typeof STANCES)[number];

// ----------------------------------------------------------------- opinions ----

export async function setOpinion(viewer: Viewer | null, claimId: string, stance: Stance, db: Db = getDb()) {
  const v = requireActive(viewer);
  if (!STANCES.includes(stance)) throw invalid("invalid_stance");
  await enforceRate(db, v.id, "opinion");
  const { claim, version } = await currentVersion(db, claimId);
  if (claim.status !== "active") throw conflict("claim_hidden");
  await db.execute(sql`
    INSERT INTO opinions (claim_version_id, user_id, stance) VALUES (${version.id}, ${v.id}, ${stance})
    ON CONFLICT (claim_version_id, user_id) DO UPDATE
      SET stance = EXCLUDED.stance,
          change_count = opinions.change_count + CASE WHEN opinions.stance <> EXCLUDED.stance THEN 1 ELSE 0 END,
          updated_at = now()`);
  await detectOpinionBurst(db, claimId, version.id);
  return { claimVersionId: version.id, stance };
}

export async function withdrawOpinion(viewer: Viewer | null, claimId: string, db: Db = getDb()) {
  const v = requireActive(viewer);
  const { version } = await currentVersion(db, claimId);
  await db.delete(opinions).where(and(eq(opinions.claimVersionId, version.id), eq(opinions.userId, v.id)));
}

export type Distribution = {
  participants: number;
  counts: Record<Stance, number>;
  shares: Record<Stance, { share: number; low: number; high: number }>;
  breakdown: { established: number; newAccounts: number; eligibleContributors: number; identityVerified: number };
};

/** Wilson 95% interval: how uncertain a share is with this many participants. */
export function wilson(k: number, n: number): { low: number; high: number } {
  if (n === 0) return { low: 0, high: 1 };
  const z = 1.96;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { low: Math.max(0, (centre - margin) / denom), high: Math.min(1, (centre + margin) / denom) };
}

export async function opinionDistribution(db: DbOrTx, claimVersionId: string): Promise<Distribution> {
  const { minAccountAgeDays, minAcceptedEvidence, minDistinctChecks } = POLICY.eligibility;
  const rows = await db.execute<{ stance: Stance; n: number; established: number; eligible: number; verified: number }>(sql`
    SELECT o.stance,
           count(*)::int AS n,
           count(*) FILTER (WHERE u.created_at <= now() - make_interval(days => ${minAccountAgeDays}))::int AS established,
           count(*) FILTER (WHERE (SELECT count(*) FROM evidence_contributions e WHERE e.user_id = u.id AND e.status = 'accepted') >= ${minAcceptedEvidence}
                              AND (SELECT count(DISTINCT claim_id) FROM evidence_contributions e WHERE e.user_id = u.id AND e.status = 'accepted') >= ${minDistinctChecks})::int AS eligible,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM identity_verifications iv WHERE iv.user_id = u.id AND iv.status = 'approved'))::int AS verified
      FROM opinions o JOIN "user" u ON u.id = o.user_id
     WHERE o.claim_version_id = ${claimVersionId}
     GROUP BY o.stance`);
  const counts = Object.fromEntries(STANCES.map((s) => [s, 0])) as Record<Stance, number>;
  let established = 0, eligible = 0, verified = 0;
  for (const r of rows.rows) {
    counts[r.stance] = r.n;
    established += r.established;
    eligible += r.eligible;
    verified += r.verified;
  }
  const participants = Object.values(counts).reduce((a, b) => a + b, 0);
  const shares = Object.fromEntries(STANCES.map((s) => [s, { share: participants ? counts[s] / participants : 0, ...wilson(counts[s], participants) }])) as Distribution["shares"];
  return { participants, counts, shares, breakdown: { established, newAccounts: participants - established, eligibleContributors: eligible, identityVerified: verified } };
}

// ----------------------------------------------------------------- comments ----

export async function addComment(viewer: Viewer | null, claimId: string, body: string, parentId: string | null, db: Db = getDb()) {
  const v = requireActive(viewer);
  const text = sanitizeDisplayText(body ?? "").trim();
  if (text.length < 2 || text.length > 5000) throw invalid("invalid_comment");
  await enforceRate(db, v.id, "comment");
  return db.transaction(async (tx) => {
    const { claim, version } = await currentVersion(tx, claimId);
    if (claim.status !== "active") throw conflict("claim_hidden");
    let parentAuthor: string | null = null;
    if (parentId) {
      const [p] = await tx.select().from(comments).where(eq(comments.id, parentId));
      if (!p || p.claimId !== claimId) throw notFound();
      parentAuthor = p.userId;
      if (parentAuthor && (await isBlockedBy(tx, parentAuthor, v.id))) throw forbidden("blocked_by_author");
    }
    const [c] = await tx
      .insert(comments)
      .values({ claimId, claimVersionId: version.id, userId: v.id, parentId, body: text, sourceUrls: extractUrls(text) })
      .returning();
    if (parentAuthor && parentAuthor !== v.id) await notify(tx, parentAuthor, "comment_reply", `comment:${c!.id}`, { commentId: c!.id, by: v.handle }, claimId);
    return c!;
  });
}

export async function deleteOwnComment(viewer: Viewer | null, commentId: string, db: Db = getDb()) {
  const v = requireActive(viewer);
  const res = await db.update(comments).set({ status: "deleted", body: "", sourceUrls: [] }).where(and(eq(comments.id, commentId), eq(comments.userId, v.id))).returning({ id: comments.id });
  if (res.length === 0) throw notFound();
}

export async function listComments(db: DbOrTx, claimId: string, blocked: Set<string> = new Set()) {
  const rows = await db
    .select({ c: comments, handle: user.handle, synthetic: user.synthetic })
    .from(comments)
    .leftJoin(user, eq(user.id, comments.userId))
    .where(eq(comments.claimId, claimId))
    .orderBy(asc(comments.createdAt))
    .limit(500);
  return rows.map(({ c, handle, synthetic }) => ({
    id: c.id,
    parentId: c.parentId,
    claimVersionId: c.claimVersionId,
    author: handle ?? null,
    authorId: c.userId,
    synthetic: Boolean(synthetic),
    body: c.status === "visible" ? c.body : "",
    status: c.status,
    hiddenReason: c.status === "hidden" ? c.hiddenReason : null,
    sourceUrls: c.status === "visible" ? c.sourceUrls : [],
    blockedAuthor: c.userId ? blocked.has(c.userId) : false,
    createdAt: c.createdAt,
  }));
}

// ----------------------------------------------------------------- evidence ----

export type EvidenceInput = { url: string; quote: string; stance: "supports" | "contradicts" | "context"; explanation: string };

export async function addEvidence(viewer: Viewer | null, claimId: string, input: EvidenceInput, db: Db = getDb()) {
  const v = requireActive(viewer);
  const normalized = normalizeUrl(input.url ?? "");
  if (!normalized || !/^(https?|fixture):\/\//.test(input.url)) throw invalid("invalid_url");
  const quote = sanitizeDisplayText(input.quote ?? "").trim();
  const explanation = sanitizeDisplayText(input.explanation ?? "").trim();
  if (quote.length < 12 || quote.length > 1500) throw invalid("invalid_quote");
  if (explanation.length < 10 || explanation.length > 3000) throw invalid("invalid_explanation");
  if (!["supports", "contradicts", "context"].includes(input.stance)) throw invalid("invalid_stance");
  await enforceRate(db, v.id, "evidence");
  const created = await db.transaction(async (tx) => {
    const { claim, version } = await currentVersion(tx, claimId);
    if (claim.status !== "active") throw conflict("claim_hidden");
    const [dup] = await tx
      .select({ id: evidenceContributions.id })
      .from(evidenceContributions)
      .where(and(eq(evidenceContributions.claimVersionId, version.id), eq(evidenceContributions.normalizedUrl, normalized), sql`${evidenceContributions.status} IN ('pending','accepted')`))
      .orderBy(asc(evidenceContributions.createdAt))
      .limit(1);
    try {
      const [e] = await tx
        .insert(evidenceContributions)
        .values({
          claimId,
          claimVersionId: version.id,
          userId: v.id,
          url: input.url.trim(),
          normalizedUrl: normalized,
          quote,
          stance: input.stance,
          explanation,
          status: dup ? "duplicate" : "pending",
          duplicateOf: dup?.id ?? null,
        })
        .returning();
      await enqueueInTx(tx, QUEUES.evidenceCheck, { evidenceId: e!.id });
      await setBookmark(tx, v.id, claimId, true);
      return e!;
    } catch (err) {
      if (pgCode(err) === "23505") throw conflict("evidence_already_submitted");
      throw err;
    }
  });
  await detectDuplicateEvidence(db, claimId, normalized);
  return created;
}

/** Reviewers accept or reject a contribution; nobody judges their own contribution. */
export async function decideEvidence(viewer: Viewer | null, evidenceId: string, decision: "accepted" | "rejected", note: string, db: Db = getDb()) {
  const reviewer = requireReviewer(viewer);
  if (!note?.trim()) throw invalid("explanation_required");
  return db.transaction(async (tx) => {
    const [e] = await tx.select().from(evidenceContributions).where(eq(evidenceContributions.id, evidenceId)).for("update");
    if (!e) throw notFound();
    if (e.userId === reviewer.id) throw forbidden("conflict_of_interest", { reasons: ["evidence_contributor"] });
    const [c] = await tx.select({ publisherId: claims.publisherId }).from(claims).where(eq(claims.id, e.claimId));
    if (c?.publisherId === reviewer.id) throw forbidden("conflict_of_interest", { reasons: ["published_claim"] });
    if (e.status === decision) throw conflict("evidence_already_decided");
    await tx.update(evidenceContributions).set({ status: decision, decidedBy: reviewer.id, decidedAt: new Date(), decisionNote: sanitizeDisplayText(note.trim()) }).where(eq(evidenceContributions.id, e.id));
    if (e.userId) await notify(tx, e.userId, "evidence_decided", `evidence:${e.id}:${decision}`, { evidenceId: e.id, decision }, e.claimId);
  });
}

export async function listEvidence(db: DbOrTx, claimId: string) {
  const rows = await db
    .select({ e: evidenceContributions, handle: user.handle, synthetic: user.synthetic, contentHash: documents.contentHash, simhash: documents.simhash, docTitle: documents.title })
    .from(evidenceContributions)
    .leftJoin(user, eq(user.id, evidenceContributions.userId))
    .leftJoin(documents, eq(documents.id, evidenceContributions.documentId))
    .where(eq(evidenceContributions.claimId, claimId))
    .orderBy(desc(evidenceContributions.createdAt))
    .limit(300);
  const groups = independenceGroups(rows.map((r) => ({ id: r.e.id, normalizedUrl: r.e.normalizedUrl, contentHash: r.contentHash, simhash: r.simhash })));
  return rows.map((r) => ({ ...r.e, author: r.handle ?? null, synthetic: Boolean(r.synthetic), docTitle: r.docTitle, independenceGroup: groups.get(r.e.id)! }));
}

/** Accepted evidence counted by independent source, so copies never multiply support. */
export function independentEvidenceCounts(list: { status: string; stance: string; hidden: boolean; independenceGroup: string; claimVersionId: string }[], claimVersionId: string) {
  const accepted = list.filter((e) => e.status === "accepted" && !e.hidden && e.claimVersionId === claimVersionId);
  const count = (stance: string) => new Set(accepted.filter((e) => e.stance === stance).map((e) => e.independenceGroup)).size;
  return { supports: count("supports"), contradicts: count("contradicts"), context: count("context"), acceptedContributions: accepted.length };
}
