/**
 * Public read models: claim pages (three separate views), feed, search, sources and versions.
 * Nothing here reads private research beyond what publication made public.
 */
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { getDb, type Db, type DbOrTx } from "@/db/client";
import {
  assertionSources,
  assertions,
  assessmentCitations,
  assessments,
  bookmarks,
  challengeVotes,
  challenges,
  claimVersions,
  claims,
  corrections,
  documents,
  opinions,
  publicEvents,
  speakers,
  user,
} from "@/db/schema";
import { foldDiacritics, normalizeInput, sanitizeDisplayText } from "@/lib/text";
import { independentEvidenceCounts, listComments, listEvidence, opinionDistribution } from "./community";
import { conflict, invalid, notFound } from "./errors";
import { currentVersion, decisionHistory, liveDecision } from "./governance";
import { blockedIds } from "./moderation";
import { notifyBookmarkers, publicEvent } from "./notifications";
import { isReviewerRole, requireReviewer, type Viewer } from "./viewer";

export async function claimBySlug(db: DbOrTx, slug: string, viewer: Viewer | null) {
  const [c] = await db.select().from(claims).where(eq(claims.slug, slug));
  if (!c) return null;
  if (c.status === "hidden" && !(viewer && isReviewerRole(viewer.role))) return null;
  return c;
}

export async function assessmentsForClaim(db: DbOrTx, claimId: string) {
  const rows = await db
    .select({ a: assessments, versionNo: claimVersions.versionNo })
    .from(assessments)
    .innerJoin(claimVersions, eq(claimVersions.id, assessments.claimVersionId))
    .where(eq(claimVersions.claimId, claimId))
    .orderBy(desc(claimVersions.versionNo), desc(assessments.versionNo));
  const ids = rows.map((r) => r.a.id);
  const cites = ids.length
    ? await db
        .select({
          c: assessmentCitations,
          doc: { id: documents.id, title: documents.title, finalUrl: documents.finalUrl, siteName: documents.siteName, language: documents.language, publishedAt: documents.publishedAt, retrievedAt: documents.retrievedAt, synthetic: documents.synthetic },
        })
        .from(assessmentCitations)
        .innerJoin(documents, eq(documents.id, assessmentCitations.documentId))
        .where(inArray(assessmentCitations.assessmentId, ids))
    : [];
  return rows.map((r) => {
    const citations = cites.filter((c) => c.c.assessmentId === r.a.id);
    const groups = (stance: string) => new Set(citations.filter((c) => c.c.stance === stance).map((c) => c.c.independenceGroup)).size;
    return { ...r.a, claimVersionNo: r.versionNo, citations, independent: { supports: groups("supports"), contradicts: groups("contradicts") } };
  });
}

export async function getClaimPage(slug: string, viewer: Viewer | null, db: Db = getDb()) {
  const claim = await claimBySlug(db, slug, viewer);
  if (!claim) return null;
  const versions = await db.select().from(claimVersions).where(eq(claimVersions.claimId, claim.id)).orderBy(desc(claimVersions.versionNo));
  const current = versions[0]!;
  const [allAssessments, history, distribution, evidence, commentList, challengeRows, correctionRows, assertionRows, publisher] = await Promise.all([
    assessmentsForClaim(db, claim.id),
    decisionHistory(db, claim.id),
    opinionDistribution(db, current.id),
    listEvidence(db, claim.id),
    listComments(db, claim.id, viewer ? await blockedIds(db, viewer.id) : new Set()),
    db.select({ ch: challenges, handle: user.handle }).from(challenges).leftJoin(user, eq(user.id, challenges.createdBy)).where(eq(challenges.claimId, claim.id)).orderBy(desc(challenges.createdAt)),
    db.select({ c: corrections, handle: user.handle }).from(corrections).leftJoin(user, eq(user.id, corrections.createdBy)).where(eq(corrections.claimId, claim.id)).orderBy(desc(corrections.createdAt)),
    db
      .select({ a: assertions, s: { id: speakers.id, name: speakers.name, slug: speakers.slug, kind: speakers.kind } })
      .from(assertions)
      .innerJoin(speakers, eq(speakers.id, assertions.speakerId))
      .where(eq(assertions.claimId, claim.id))
      .orderBy(asc(assertions.createdAt)),
    claim.publisherId ? db.select({ handle: user.handle }).from(user).where(eq(user.id, claim.publisherId)) : Promise.resolve([]),
  ]);
  const sources = assertionRows.length
    ? await db.select().from(assertionSources).where(inArray(assertionSources.assertionId, assertionRows.map((r) => r.a.id)))
    : [];
  const live = await liveDecision(db, current.id);
  let viewerState: { bookmarked: boolean; opinion: string | null; challengeVotes: Record<string, boolean> } | null = null;
  if (viewer) {
    const [b] = await db.select().from(bookmarks).where(and(eq(bookmarks.userId, viewer.id), eq(bookmarks.claimId, claim.id)));
    const [o] = await db.select({ stance: opinions.stance }).from(opinions).where(and(eq(opinions.userId, viewer.id), eq(opinions.claimVersionId, current.id)));
    const votes = challengeRows.length
      ? await db.select().from(challengeVotes).where(and(eq(challengeVotes.userId, viewer.id), inArray(challengeVotes.challengeId, challengeRows.map((c) => c.ch.id))))
      : [];
    viewerState = { bookmarked: Boolean(b), opinion: o?.stance ?? null, challengeVotes: Object.fromEntries(votes.map((v) => [v.challengeId, v.supports])) };
  }
  return {
    claim,
    publisherHandle: publisher[0]?.handle ?? null,
    versions,
    current,
    assessments: allAssessments,
    currentAssessment: allAssessments.find((a) => a.claimVersionId === current.id) ?? null,
    decision: live,
    history,
    distribution,
    evidence,
    evidenceCounts: independentEvidenceCounts(evidence, current.id),
    comments: commentList,
    challenges: challengeRows.map((r) => ({ ...r.ch, author: r.handle ?? null })),
    corrections: correctionRows.map((r) => ({ ...r.c, author: r.handle ?? null })),
    assertions: assertionRows.map((r) => ({ ...r.a, speaker: r.s, sources: sources.filter((s) => s.assertionId === r.a.id) })),
    viewerState,
  };
}

export type FeedItem = { id: number; kind: string; createdAt: Date; slug: string; wording: string; topic: string; synthetic: boolean; data: unknown };

export async function listFeed(db: DbOrTx, opts: { before?: number; limit?: number } = {}): Promise<FeedItem[]> {
  const limit = Math.min(opts.limit ?? 30, 100);
  const rows = await db
    .select({ e: publicEvents, slug: claims.slug, topic: claims.topic, synthetic: claims.synthetic, wording: sql<string>`(SELECT wording FROM claim_versions v WHERE v.claim_id = ${claims.id} ORDER BY version_no DESC LIMIT 1)` })
    .from(publicEvents)
    .innerJoin(claims, and(eq(claims.id, publicEvents.claimId), eq(claims.status, "active")))
    .where(opts.before ? lt(publicEvents.id, opts.before) : undefined)
    .orderBy(desc(publicEvents.id))
    .limit(limit);
  return rows.map((r) => ({ id: r.e.id, kind: r.e.kind, createdAt: r.e.createdAt, slug: r.slug, wording: r.wording, topic: r.topic, synthetic: r.synthetic, data: r.e.data }));
}

/** Rough Polish-friendly prefix stems: "Warszawie" also finds "Warszawa". */
export function searchTerms(q: string): string[] {
  return normalizeInput(q)
    .split(" ")
    .filter((w) => w.length >= 2)
    .slice(0, 12)
    .map((w) => (w.length >= 6 ? w.slice(0, Math.max(4, w.length - 3)) : w.length >= 5 ? w.slice(0, 4) : w));
}

export async function searchPublic(db: DbOrTx, q: string, limit = 20) {
  const query = sanitizeDisplayText(q).trim().slice(0, 300);
  if (normalizeInput(query).length < 2) return { claims: [], sources: [] };
  const folded = foldDiacritics(query.toLowerCase());
  const terms = searchTerms(query);
  // Folded whole words; the score averages their best match so every word of the query counts.
  const words = `{${normalizeInput(query).split(" ").filter((w) => w.length >= 2).slice(0, 8).map((w) => `"${w}"`).join(",")}}`;
  const tsquery = terms.map((t) => `${t.replace(/[^a-z0-9]/g, "")}:*`).filter((t) => t.length > 2).join(" & ");
  const claimRows = await db.execute<{ slug: string; wording: string; topic: string; synthetic: boolean; created_at: Date; outcome: string | null; decision_status: string | null; decision_outcome: string | null; score: number }>(sql`
    WITH cur AS (
      SELECT DISTINCT ON (v.claim_id) v.* FROM claim_versions v ORDER BY v.claim_id, v.version_no DESC
    )
    SELECT c.slug, cur.wording, c.topic, c.synthetic, c.created_at,
           (SELECT a.outcome FROM assessments a WHERE a.claim_version_id = cur.id ORDER BY a.version_no DESC LIMIT 1) AS outcome,
           d.status AS decision_status, d.outcome AS decision_outcome,
           (SELECT avg(word_similarity(w, cur.search_text)) FROM unnest(${words}::text[]) w)
             + CASE WHEN ${tsquery} <> '' AND to_tsvector('simple', cur.search_text) @@ to_tsquery('simple', ${tsquery || "x"}) THEN 0.3 ELSE 0 END AS score
      FROM cur
      JOIN claims c ON c.id = cur.claim_id AND c.status = 'active'
      LEFT JOIN decisions d ON d.claim_version_id = cur.id AND d.status <> 'reversed'
     WHERE (SELECT avg(word_similarity(w, cur.search_text)) FROM unnest(${words}::text[]) w) > 0.45
        OR (${tsquery} <> '' AND to_tsvector('simple', cur.search_text) @@ to_tsquery('simple', ${tsquery || "x"}))
     ORDER BY score DESC, c.created_at DESC
     LIMIT ${limit}`);
  // Only documents cited by public claims or accepted public evidence are searchable.
  const sourceRows = await db.execute<{ id: string; title: string | null; final_url: string; site_name: string | null; retrieved_at: Date; score: number }>(sql`
    SELECT d.id, d.title, d.final_url, d.site_name, d.retrieved_at, word_similarity(${folded}, d.search_text) AS score
      FROM documents d
     WHERE d.fetch_status = 'ok'
       AND (EXISTS (SELECT 1 FROM assessment_citations ac JOIN assessments a ON a.id = ac.assessment_id
                     JOIN claim_versions v ON v.id = a.claim_version_id JOIN claims c ON c.id = v.claim_id AND c.status = 'active'
                    WHERE ac.document_id = d.id)
         OR EXISTS (SELECT 1 FROM evidence_contributions e JOIN claims c ON c.id = e.claim_id AND c.status = 'active'
                    WHERE e.document_id = d.id AND e.status = 'accepted' AND NOT e.hidden))
       AND (word_similarity(${folded}, d.search_text) > 0.4
            OR (${tsquery} <> '' AND to_tsvector('simple', d.search_text) @@ to_tsquery('simple', ${tsquery || "x"})))
     ORDER BY score DESC
     LIMIT ${Math.min(limit, 10)}`);
  return { claims: claimRows.rows, sources: sourceRows.rows };
}

/** Public source page: the document and the public claims that cite it. */
export async function getSource(db: DbOrTx, documentId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(documentId)) return null;
  const [doc] = await db
    .select({ id: documents.id, title: documents.title, finalUrl: documents.finalUrl, siteName: documents.siteName, publishedAt: documents.publishedAt, retrievedAt: documents.retrievedAt, language: documents.language, contentHash: documents.contentHash, synthetic: documents.synthetic })
    .from(documents)
    .where(eq(documents.id, documentId));
  if (!doc) return null;
  const citing = await db.execute<{ slug: string; wording: string; quote: string; stance: string; translation: string | null }>(sql`
    SELECT c.slug, v.wording, ac.quote, ac.stance, ac.translation
      FROM assessment_citations ac
      JOIN assessments a ON a.id = ac.assessment_id
      JOIN claim_versions v ON v.id = a.claim_version_id
      JOIN claims c ON c.id = v.claim_id AND c.status = 'active'
     WHERE ac.document_id = ${documentId}
    UNION
    SELECT c.slug, v.wording, e.quote, e.stance, NULL
      FROM evidence_contributions e
      JOIN claim_versions v ON v.id = e.claim_version_id
      JOIN claims c ON c.id = e.claim_id AND c.status = 'active'
     WHERE e.document_id = ${documentId} AND e.status = 'accepted' AND NOT e.hidden`);
  if (citing.rows.length === 0) return null; // documents retrieved only for private research stay private
  return { doc, citing: citing.rows };
}

/**
 * Changes a claim's wording. A material change creates a new version that starts without votes,
 * reviews or assessments; a non-material correction (spelling) keeps them and is recorded.
 */
export async function changeWording(
  viewer: Viewer | null,
  claimId: string,
  input: { wording: string; timePeriod?: string | null; contextNote?: string | null; reason: string; material: boolean },
  db: Db = getDb(),
) {
  const reviewer = requireReviewer(viewer);
  const wording = sanitizeDisplayText(input.wording ?? "").trim();
  const reason = sanitizeDisplayText(input.reason ?? "").trim();
  if (wording.length < 5 || wording.length > 2000) throw invalid("invalid_wording");
  if (reason.length < 10) throw invalid("explanation_required");
  return db.transaction(async (tx) => {
    await tx.select({ id: claims.id }).from(claims).where(eq(claims.id, claimId)).for("update");
    const { version } = await currentVersion(tx, claimId);
    if (version.wording === wording && !input.material) throw conflict("wording_unchanged");
    if (input.material) {
      const [nv] = await tx
        .insert(claimVersions)
        .values({ claimId, versionNo: version.versionNo + 1, wording, timePeriod: input.timePeriod ?? version.timePeriod, contextNote: input.contextNote ?? null, changeReason: reason, createdBy: reviewer.id })
        .returning();
      await tx.insert(corrections).values({ claimId, kind: "wording", explanation: reason, createdBy: reviewer.id, related: { material: true, fromVersion: version.versionNo, toVersion: nv!.versionNo, before: version.wording, after: wording } });
      await publicEvent(tx, "version_created", claimId, `version:${nv!.id}`, { versionNo: nv!.versionNo });
      await notifyBookmarkers(tx, claimId, "claim_new_version", `version:${nv!.id}`, { versionNo: nv!.versionNo }, reviewer.id);
      return { versionNo: nv!.versionNo, material: true };
    }
    await tx.update(claimVersions).set({ wording, contextNote: input.contextNote ?? version.contextNote }).where(eq(claimVersions.id, version.id));
    await tx.insert(corrections).values({ claimId, kind: "wording", explanation: reason, createdBy: reviewer.id, related: { material: false, version: version.versionNo, before: version.wording, after: wording } });
    await notifyBookmarkers(tx, claimId, "claim_correction", `wording:${version.id}:${Date.now()}`, {}, reviewer.id);
    return { versionNo: version.versionNo, material: false };
  });
}

export async function listBookmarks(db: DbOrTx, userId: string) {
  return db
    .select({ slug: claims.slug, topic: claims.topic, synthetic: claims.synthetic, savedAt: bookmarks.createdAt, wording: sql<string>`(SELECT wording FROM claim_versions v WHERE v.claim_id = ${claims.id} ORDER BY version_no DESC LIMIT 1)` })
    .from(bookmarks)
    .innerJoin(claims, and(eq(claims.id, bookmarks.claimId), eq(claims.status, "active")))
    .where(eq(bookmarks.userId, userId))
    .orderBy(desc(bookmarks.createdAt));
}

export async function claimIdBySlug(db: DbOrTx, slug: string): Promise<string> {
  const [c] = await db.select({ id: claims.id }).from(claims).where(eq(claims.slug, slug));
  if (!c) throw notFound("claim_not_found");
  return c.id;
}
