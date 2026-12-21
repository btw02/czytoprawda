/**
 * Private research requests: submission (idempotent, transactional with its job), status,
 * clarification, retry and cancellation. Every read and write checks ownership; a request owned
 * by someone else is reported as not found so its existence is not revealed.
 */
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb, type Db, type DbOrTx } from "@/db/client";
import {
  assessmentCitations,
  assessments,
  claims,
  documents,
  providerCalls,
  researchDocuments,
  researchEvents,
  researchRequests,
  workerHeartbeats,
} from "@/db/schema";
import { env } from "@/lib/env";
import { POLICY } from "@/lib/policy";
import { maxCost, pricingFor } from "@/lib/pricing";
import { STAGE_BOUNDS, STAGES } from "@/lib/research-bounds";
import { normalizeInput, normalizeUrl, sanitizeDisplayText } from "@/lib/text";
import { assertCanAdmit, reconcileStartedCalls } from "../budget";
import { AppError, conflict, notFound } from "../errors";
import { enqueueInTx, QUEUES } from "../jobs";
import { enforceRate } from "../ratelimit";
import type { Viewer } from "../viewer";

export const ACTIVE_STATUSES = ["queued", "interpreting", "researching", "retrieving", "assessing", "validating"] as const;
const TERMINAL = new Set(["completed", "failed", "cancelled", "interrupted"]);

export type ResearchInput = {
  kind: "question" | "statement" | "url";
  text: string;
  url?: string;
  idempotencyKey: string;
  refresh?: boolean;
  refreshOfClaimId?: string;
};

export function currentProviderModel(): { provider: string; model: string } {
  return env.researchProvider === "fixture" ? { provider: "fixture", model: "fixture" } : { provider: "openai", model: env.openaiModel };
}

/** Maximum cost of one complete research run with the configured model. */
export function maxResearchCost(): number {
  const pricing = pricingFor(currentProviderModel().model);
  if (!pricing) throw new AppError("pricing_unknown", 503, { model: currentProviderModel().model });
  return STAGES.reduce((sum, s) => sum + maxCost(pricing, STAGE_BOUNDS[s]), 0);
}

export function assertProviderConfigured(): void {
  const { provider, model } = currentProviderModel();
  if (provider === "openai" && !env.openaiApiKey) throw new AppError("provider_not_configured", 503);
  if (!pricingFor(model)) throw new AppError("pricing_unknown", 503, { model });
}

function deadlineFromNow(minutes: number = POLICY.research.deadlineMinutes): Date {
  return new Date(Date.now() + minutes * 60_000);
}

export async function addEvent(db: DbOrTx, researchId: string, stage: string, messageKey: string, detail?: object) {
  await db.insert(researchEvents).values({ researchId, stage, messageKey, detail: detail ?? null });
}

export type SubmitResult = { research: typeof researchRequests.$inferSelect; reused: "none" | "idempotent" | "own" };

export async function submitResearch(viewer: Viewer, input: ResearchInput, db: Db = getDb()): Promise<SubmitResult> {
  const text = sanitizeDisplayText(input.text).trim();
  const url = input.kind === "url" ? (input.url ?? input.text).trim() : null;
  if (input.kind === "url" && (!url || !normalizeUrl(url) || url.startsWith("fixture:"))) throw new AppError("invalid_url", 422);
  const normalized = input.kind === "url" ? `url:${normalizeUrl(url!)}` : normalizeInput(text);
  if (normalized.replace(/^url:/, "").length < 3) throw new AppError("input_too_short", 422);

  const [existing] = await db
    .select()
    .from(researchRequests)
    .where(and(eq(researchRequests.ownerId, viewer.id), eq(researchRequests.idempotencyKey, input.idempotencyKey)));
  if (existing) return { research: existing, reused: "idempotent" };

  if (!input.refresh) {
    const since = new Date(Date.now() - POLICY.research.reuseOwnResearchDays * 86400_000);
    const [own] = await db
      .select()
      .from(researchRequests)
      .where(
        and(
          eq(researchRequests.ownerId, viewer.id),
          eq(researchRequests.normalizedInput, normalized),
          eq(researchRequests.status, "completed"),
          gte(researchRequests.createdAt, since),
        ),
      )
      .orderBy(desc(researchRequests.createdAt))
      .limit(1);
    if (own) return { research: own, reused: "own" };
  }

  assertProviderConfigured();
  await assertCanAdmit(db, maxResearchCost());
  await enforceRate(db, viewer.id, "research_submit");

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(researchRequests)
      .values({
        ownerId: viewer.id,
        idempotencyKey: input.idempotencyKey,
        inputKind: input.kind,
        inputText: input.kind === "url" ? url! : text,
        inputUrl: url,
        normalizedInput: normalized,
        locale: viewer.locale,
        refreshOfClaimId: input.refreshOfClaimId ?? null,
        synthetic: currentProviderModel().provider === "fixture",
        deadlineAt: deadlineFromNow(),
      })
      .onConflictDoNothing({ target: [researchRequests.ownerId, researchRequests.idempotencyKey] })
      .returning();
    if (!row) {
      // A concurrent request with the same key won the race; return its record.
      const [winner] = await tx
        .select()
        .from(researchRequests)
        .where(and(eq(researchRequests.ownerId, viewer.id), eq(researchRequests.idempotencyKey, input.idempotencyKey)));
      if (!winner) throw conflict("idempotency_conflict");
      return { research: winner, reused: "idempotent" as const };
    }
    await addEvent(tx, row.id, "queued", "research.event.queued");
    await enqueueInTx(tx, QUEUES.research, { researchId: row.id }, row.id);
    return { research: row, reused: "none" as const };
  });
}

async function ownedOrThrow(db: DbOrTx, viewer: Viewer, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound();
  const [row] = await db
    .select()
    .from(researchRequests)
    .where(and(eq(researchRequests.id, id), eq(researchRequests.ownerId, viewer.id)));
  if (!row) throw notFound();
  return row;
}

/**
 * Requests whose deadline passed are failed here as well as by the worker's sweep, so a stopped
 * worker can never leave a permanent spinner. Paid calls still marked "started" become uncertain.
 */
export async function expireIfOverdue(db: Db, id: string): Promise<void> {
  const [row] = await db.select().from(researchRequests).where(eq(researchRequests.id, id));
  if (!row || TERMINAL.has(row.status) || row.deadlineAt > new Date()) return;
  await reconcileStartedCalls(db, id);
  if (row.status === "needs_clarification") {
    await db.update(researchRequests).set({ status: "cancelled", errorCode: "clarification_expired", updatedAt: new Date() }).where(and(eq(researchRequests.id, id), eq(researchRequests.status, row.status)));
  } else {
    await db.update(researchRequests).set({ status: "failed", errorCode: "deadline_exceeded", updatedAt: new Date() }).where(and(eq(researchRequests.id, id), eq(researchRequests.status, row.status)));
  }
  await addEvent(db, id, "deadline", row.status === "needs_clarification" ? "research.event.clarificationExpired" : "research.event.deadline");
}

export async function getResearch(viewer: Viewer, id: string, db: Db = getDb()) {
  await ownedOrThrow(db, viewer, id);
  await expireIfOverdue(db, id);
  const research = await ownedOrThrow(db, viewer, id);
  const events = await db.select().from(researchEvents).where(eq(researchEvents.researchId, id)).orderBy(asc(researchEvents.id));
  const docs = await db
    .select({
      id: documents.id,
      url: documents.url,
      finalUrl: documents.finalUrl,
      title: documents.title,
      siteName: documents.siteName,
      publishedAt: documents.publishedAt,
      retrievedAt: documents.retrievedAt,
      language: documents.language,
      fetchStatus: documents.fetchStatus,
      fetchError: documents.fetchError,
      independenceGroup: researchDocuments.independenceGroup,
      stanceHint: researchDocuments.stanceHint,
      synthetic: documents.synthetic,
    })
    .from(researchDocuments)
    .innerJoin(documents, eq(documents.id, researchDocuments.documentId))
    .where(eq(researchDocuments.researchId, id))
    .orderBy(asc(researchDocuments.rank));
  const [assessment] = await db.select().from(assessments).where(eq(assessments.researchId, id));
  const citations = assessment
    ? await db
        .select({ c: assessmentCitations, doc: { id: documents.id, title: documents.title, finalUrl: documents.finalUrl, siteName: documents.siteName, language: documents.language, retrievedAt: documents.retrievedAt, publishedAt: documents.publishedAt } })
        .from(assessmentCitations)
        .innerJoin(documents, eq(documents.id, assessmentCitations.documentId))
        .where(eq(assessmentCitations.assessmentId, assessment.id))
    : [];
  const calls = await db
    .select({
      stage: providerCalls.stage,
      attempt: providerCalls.attempt,
      status: providerCalls.status,
      model: providerCalls.model,
      costUsd: providerCalls.costUsd,
      reservedUsd: providerCalls.reservedUsd,
      inputTokens: providerCalls.inputTokens,
      outputTokens: providerCalls.outputTokens,
      toolCalls: providerCalls.toolCalls,
      latencyMs: providerCalls.latencyMs,
      costBasis: providerCalls.costBasis,
    })
    .from(providerCalls)
    .where(eq(providerCalls.researchId, id))
    .orderBy(asc(providerCalls.startedAt));
  const [published] = await db.select({ slug: claims.slug }).from(claims).where(eq(claims.sourceResearchId, id));
  return { research, events, documents: docs, assessment: assessment ?? null, citations, calls, publishedSlug: published?.slug ?? null };
}

export async function listResearch(viewer: Viewer, db: Db = getDb()) {
  return db
    .select({
      id: researchRequests.id,
      inputKind: researchRequests.inputKind,
      inputText: researchRequests.inputText,
      claimText: researchRequests.claimText,
      status: researchRequests.status,
      createdAt: researchRequests.createdAt,
      costUsd: researchRequests.costUsd,
      synthetic: researchRequests.synthetic,
      outcome: assessments.outcome,
      publishedSlug: claims.slug,
    })
    .from(researchRequests)
    .leftJoin(assessments, eq(assessments.researchId, researchRequests.id))
    .leftJoin(claims, eq(claims.sourceResearchId, researchRequests.id))
    .where(eq(researchRequests.ownerId, viewer.id))
    .orderBy(desc(researchRequests.createdAt))
    .limit(200);
}

export async function answerClarification(viewer: Viewer, id: string, answer: string, db: Db = getDb()) {
  const clean = sanitizeDisplayText(answer).trim();
  if (clean.length < 1 || clean.length > 1000) throw new AppError("invalid_answer", 422);
  await assertCanAdmit(db, maxResearchCost());
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(researchRequests)
      .where(and(eq(researchRequests.id, id), eq(researchRequests.ownerId, viewer.id)))
      .for("update");
    if (!row) throw notFound();
    if (row.status !== "needs_clarification") throw conflict("not_awaiting_clarification");
    await tx
      .update(researchRequests)
      .set({ status: "queued", clarificationAnswer: clean, interpretation: null, pass: sql`${researchRequests.pass} + 1`, deadlineAt: deadlineFromNow(), updatedAt: new Date() })
      .where(eq(researchRequests.id, id));
    await addEvent(tx, id, "queued", "research.event.clarified");
    await enqueueInTx(tx, QUEUES.research, { researchId: id });
  });
}

/** Explicit retry by the owner. For interrupted requests the UI warns that billed work may repeat. */
export async function retryResearch(viewer: Viewer, id: string, db: Db = getDb()) {
  assertProviderConfigured();
  await assertCanAdmit(db, maxResearchCost());
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(researchRequests)
      .where(and(eq(researchRequests.id, id), eq(researchRequests.ownerId, viewer.id)))
      .for("update");
    if (!row) throw notFound();
    if (row.status !== "failed" && row.status !== "interrupted") throw conflict("not_retryable");
    await tx
      .update(researchRequests)
      .set({ status: "queued", errorCode: null, pass: sql`${researchRequests.pass} + 1`, deadlineAt: deadlineFromNow(), updatedAt: new Date() })
      .where(eq(researchRequests.id, id));
    await addEvent(tx, id, "queued", "research.event.retried");
    await enqueueInTx(tx, QUEUES.research, { researchId: id });
  });
}

export async function cancelResearch(viewer: Viewer, id: string, db: Db = getDb()) {
  const row = await ownedOrThrow(db, viewer, id);
  if (!["queued", "needs_clarification", "failed", "interrupted"].includes(row.status)) throw conflict("not_cancellable");
  const updated = await db
    .update(researchRequests)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(researchRequests.id, id), eq(researchRequests.status, row.status)))
    .returning({ id: researchRequests.id });
  if (updated.length === 0) throw conflict("state_changed");
  await addEvent(db, id, "cancelled", "research.event.cancelled");
}

/** True when a worker has reported in recently; used to warn that research is waiting. */
export async function workerOnline(db: DbOrTx = getDb()): Promise<boolean> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(workerHeartbeats)
    .where(gte(workerHeartbeats.seenAt, new Date(Date.now() - 2 * 60_000)));
  return (r?.n ?? 0) > 0;
}

export async function researchInProgressCount(db: DbOrTx, ownerId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(researchRequests)
    .where(and(eq(researchRequests.ownerId, ownerId), inArray(researchRequests.status, [...ACTIVE_STATUSES])));
  return r?.n ?? 0;
}
