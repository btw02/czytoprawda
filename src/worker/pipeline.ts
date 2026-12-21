/**
 * The research pipeline: interpret → discover → retrieve → assess → validate.
 *
 * Durability rules:
 * - Each stage stores its result on the research row (or in provider_calls.output) before the
 *   next stage starts, so a restarted job resumes instead of repeating work.
 * - Paid calls are keyed by (research, stage, pass). A succeeded call's stored output is reused.
 * - A paid call left "started" by a crashed attempt has an unknown outcome: it is charged at its
 *   reserved maximum and the research becomes "interrupted"; only the owner can retry it.
 * - Business failures are recorded on the row and never thrown back to the queue, so pg-boss
 *   retries happen only after crashes.
 */
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { assessmentCitations, assessments, claimVersions, claims, documents, providerCalls, researchDocuments, researchRequests } from "@/db/schema";
import { isLocale, type Locale } from "@/i18n";
import { POLICY } from "@/lib/policy";
import { maxCost, pricingFor, usageCost } from "@/lib/pricing";
import { LIMITS, STAGE_BOUNDS, type PaidStage } from "@/lib/research-bounds";
import { independenceGroups, normalizeUrl, sha256, simhash } from "@/lib/text";
import { reconcileStartedCalls, reserve, settle } from "@/server/budget";
import { AppError, pgCode } from "@/server/errors";
import { notify } from "@/server/notifications";
import { addEvent, expireIfOverdue } from "@/server/research/service";
import { ProviderError, type Discovery, type Interpretation, type PromptDocument, type RawAssessment, type ResearchProvider } from "./provider/types";
import { extract } from "./retrieval/extract";
import { FetchRefused, safeFetch } from "./retrieval/safe-fetch";
import { InvalidAssessment, validateAssessment, type ValidationDoc } from "./validate";

type Research = typeof researchRequests.$inferSelect;
type DocumentRow = typeof documents.$inferSelect;
export type FetchDocument = (url: string) => Promise<{ finalUrl: string; status: number; contentType: string; title: string | null; siteName: string | null; publishedAt: Date | null; language: string | null; text: string; byteSize: number }>;

export type PipelineDeps = {
  db: Db;
  provider: ResearchProvider;
  fetchDocument?: FetchDocument;
  signal?: AbortSignal;
  now?: () => Date;
  /** "evaluation" spending is additionally capped by POLICY.budget.evaluationCapUsd. */
  purpose?: "research" | "evaluation";
};

const ORDER = ["queued", "interpreting", "researching", "retrieving", "assessing", "validating"] as const;
type ActiveStatus = (typeof ORDER)[number];

class Stop extends Error {}

export async function runResearch(researchId: string, deps: PipelineDeps): Promise<void> {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const load = async () => (await db.select().from(researchRequests).where(eq(researchRequests.id, researchId)))[0];

  let r = await load();
  if (!r || !(ORDER as readonly string[]).includes(r.status)) return;
  if (r.deadlineAt <= now()) return expireIfOverdue(db, researchId);

  // Recover from a crashed attempt: never replay a paid request whose outcome is unknown.
  if ((await reconcileStartedCalls(db, researchId)) > 0) {
    await finish(db, r, "interrupted", "uncertain_provider_call");
    return;
  }

  const locale: Locale = isLocale(r.locale) ? r.locale : "pl";
  const today = now().toISOString().slice(0, 10);
  const deadline = AbortSignal.timeout(Math.max(1, r.deadlineAt.getTime() - now().getTime()));
  const signal = deps.signal ? AbortSignal.any([deps.signal, deadline]) : deadline;

  const advance = async (to: ActiveStatus, messageKey: string) => {
    r = (await load())!;
    const from = ORDER.indexOf(r.status as ActiveStatus);
    if (from < 0) throw new Stop();
    if (from >= ORDER.indexOf(to)) return;
    for (let i = from + 1; i <= ORDER.indexOf(to); i++) {
      const next = ORDER[i]!;
      const done = await db
        .update(researchRequests)
        .set({ status: next, updatedAt: new Date() })
        .where(and(eq(researchRequests.id, researchId), eq(researchRequests.status, ORDER[i - 1]!)))
        .returning({ id: researchRequests.id });
      if (done.length === 0) throw new Stop(); // cancelled or taken over meanwhile
    }
    await addEvent(db, researchId, to, messageKey);
  };

  const paid = <T>(stage: PaidStage, fn: (s: AbortSignal) => Promise<{ output: T; usage: import("@/lib/pricing").Usage; responseId?: string }>) =>
    paidStage(db, deps.provider, r!, stage, signal, fn, deps.purpose ?? "research");

  try {
    // 1. Interpretation -------------------------------------------------------------------
    let interpretation = r.interpretation as Interpretation | null;
    if (!interpretation) {
      await advance("interpreting", "research.event.interpreting");
      interpretation = await interpret(db, deps, r, locale, today, (fn) => paid("interpret", fn), signal);
      r = (await load())!;
      if (!interpretation.checkable || interpretation.kind !== "factual") {
        await completeNotCheckable(db, r, interpretation, deps.provider, now());
        return;
      }
      if (interpretation.needs_clarification && !r.clarificationAnswer) {
        await db
          .update(researchRequests)
          .set({
            status: "needs_clarification",
            clarification: { question: interpretation.clarification_question, options: interpretation.clarification_options },
            deadlineAt: new Date(Date.now() + POLICY.research.clarificationWaitDays * 86400_000),
            updatedAt: new Date(),
          })
          .where(and(eq(researchRequests.id, researchId), eq(researchRequests.status, "interpreting")));
        await addEvent(db, researchId, "needs_clarification", "research.event.needsClarification");
        await notify(db, r.ownerId, "research_needs_clarification", `research:${researchId}:clarify:${r.pass}`, { researchId });
        return;
      }
    }

    // 2. Discovery -----------------------------------------------------------------------
    let discovery = r.discovery as Discovery | null;
    if (!discovery) {
      await advance("researching", "research.event.researching");
      discovery = await paid("discover", (s) => deps.provider.discover({ claim: interpretation!.claim, timePeriod: interpretation!.time_period, locale, today }, s));
      await db.update(researchRequests).set({ discovery, updatedAt: new Date() }).where(eq(researchRequests.id, researchId));
    }

    // 3. Retrieval (free; redone from scratch if a previous attempt stopped midway) -----------
    await advance("retrieving", "research.event.retrieving");
    const docs = await retrieveSources(db, deps, r, discovery, signal);

    // 4. Assessment ----------------------------------------------------------------------
    await advance("assessing", "research.event.assessing");
    const { promptDocs, validationDocs, unavailable } = buildPromptDocuments(docs);
    const raw = await paid("assess", (s) =>
      deps.provider.assess({ claim: interpretation!.claim, timePeriod: interpretation!.time_period, locale, today, documents: promptDocs, unavailable }, s),
    );

    // 5. Validation and completion ----------------------------------------------------------
    await advance("validating", "research.event.validating");
    await completeAssessment(db, (await load())!, interpretation, raw as RawAssessment, validationDocs, deps.provider, locale, now());
  } catch (err) {
    if (err instanceof Stop) return;
    const current = await load();
    if (!current || !(ORDER as readonly string[]).includes(current.status)) return;
    if (err instanceof ProviderError) {
      await finish(db, current, err.certainty === "uncertain" ? "interrupted" : "failed", err.code);
    } else if (err instanceof AppError) {
      await finish(db, current, "failed", err.code);
    } else if (err instanceof InvalidAssessment) {
      await finish(db, current, "failed", `invalid_assessment:${err.message}`);
    } else if (err instanceof FetchRefused) {
      await finish(db, current, "failed", `article_${err.status}`);
    } else {
      console.error(`[research ${researchId}] unexpected error:`, err instanceof Error ? err.message : err);
      await finish(db, current, "failed", "internal_error");
    }
  }
}

async function finish(db: Db, r: Research, status: "failed" | "interrupted", code: string) {
  // interrupted is only reachable from active stages; queued -> interrupted is not a valid transition.
  const target = status === "interrupted" && r.status === "queued" ? "failed" : status;
  const updated = await db
    .update(researchRequests)
    .set({ status: target, errorCode: code, updatedAt: new Date() })
    .where(and(eq(researchRequests.id, r.id), eq(researchRequests.status, r.status)))
    .returning({ id: researchRequests.id });
  if (updated.length === 0) return;
  await updateCost(db, r.id);
  await addEvent(db, r.id, target, target === "interrupted" ? "research.event.interrupted" : "research.event.failed", { code });
  await notify(db, r.ownerId, "research_failed", `research:${r.id}:${target}:${r.pass}`, { researchId: r.id, code });
}

async function updateCost(db: Db, researchId: string) {
  await db.execute(sql`
    UPDATE research_requests SET cost_usd = coalesce((SELECT sum(coalesce(cost_usd, reserved_usd)) FROM provider_calls WHERE research_id = ${researchId} AND status <> 'started'), 0)
     WHERE id = ${researchId}`);
}

async function paidStage<T>(
  db: Db,
  provider: ResearchProvider,
  r: Research,
  stage: PaidStage,
  signal: AbortSignal,
  fn: (s: AbortSignal) => Promise<{ output: T; usage: import("@/lib/pricing").Usage; responseId?: string }>,
  purpose: "research" | "evaluation" = "research",
): Promise<T> {
  const [prior] = await db
    .select()
    .from(providerCalls)
    .where(and(eq(providerCalls.researchId, r.id), eq(providerCalls.stage, stage), eq(providerCalls.attempt, r.pass)));
  if (prior?.status === "succeeded") return prior.output as T;
  if (prior?.status === "uncertain" || prior?.status === "started") throw new ProviderError("uncertain", "uncertain_provider_call");
  if (prior?.status === "failed") throw new ProviderError("definite", prior.errorCode ?? "provider_error");

  const pricing = pricingFor(provider.model);
  if (!pricing) throw new AppError("pricing_unknown", 503);
  let callId: string;
  try {
    callId = await reserve(db, { researchId: r.id, purpose, stage, attempt: r.pass, provider: provider.name, model: provider.model, amountUsd: maxCost(pricing, STAGE_BOUNDS[stage]) });
  } catch (err) {
    if (pgCode(err) === "23505") throw new Stop(); // another attempt is already running this stage
    throw err;
  }
  const started = Date.now();
  try {
    const result = await fn(signal);
    await settle(db, callId, { status: "succeeded", usage: result.usage, costUsd: usageCost(pricing, result.usage), responseId: result.responseId, latencyMs: Date.now() - started, output: result.output });
    await updateCost(db, r.id);
    return result.output;
  } catch (err) {
    const pe = err instanceof ProviderError ? err : new ProviderError("uncertain", "unexpected_error");
    if (pe.certainty === "definite") {
      await settle(db, callId, { status: "failed", errorCode: pe.code, latencyMs: Date.now() - started, usage: pe.usage, costUsd: pe.usage ? usageCost(pricing, pe.usage) : 0 });
    } else {
      await settle(db, callId, { status: "uncertain", errorCode: pe.code, latencyMs: Date.now() - started });
    }
    await updateCost(db, r.id);
    throw pe;
  }
}

async function interpret(
  db: Db,
  deps: PipelineDeps,
  r: Research,
  locale: Locale,
  today: string,
  paid: (fn: (s: AbortSignal) => ReturnType<ResearchProvider["interpret"]>) => Promise<Interpretation>,
  signal: AbortSignal,
): Promise<Interpretation> {
  let interpretation: Interpretation;
  if (r.refreshOfClaimId) {
    // Refreshing a public claim re-investigates its exact current wording; no interpretation call.
    const [cv] = await db
      .select({ wording: claimVersions.wording, timePeriod: claimVersions.timePeriod, topic: claims.topic })
      .from(claims)
      .innerJoin(claimVersions, eq(claimVersions.claimId, claims.id))
      .where(eq(claims.id, r.refreshOfClaimId))
      .orderBy(sql`${claimVersions.versionNo} DESC`)
      .limit(1);
    if (!cv) throw new AppError("claim_not_found", 404);
    interpretation = {
      kind: "factual", checkable: true, claim: cv.wording, input_language: locale, time_period: cv.timePeriod ?? "",
      needs_clarification: false, clarification_question: "", clarification_options: [],
      explicit_assertion: { present: false, speaker: "", quote: "" }, not_checkable_reason: "", topic: cv.topic as Interpretation["topic"], other_claims_in_article: [],
    };
  } else {
    let article: { url: string; title: string | null; text: string; documentId: string } | null = (r.article as typeof article) ?? null;
    if (r.inputKind === "url" && !article) {
      const doc = await fetchAndStore(db, deps, r.inputUrl!, signal);
      if (doc.fetchStatus !== "ok" || !doc.text) throw new FetchRefused(doc.fetchStatus === "ok" ? "error" : (doc.fetchStatus as "blocked"), doc.fetchError ?? "article");
      article = { url: doc.finalUrl, title: doc.title, text: doc.text.slice(0, LIMITS.articleChars), documentId: doc.id };
      await db.update(researchRequests).set({ article: { ...article, text: article.text.slice(0, 2000) } }).where(eq(researchRequests.id, r.id));
    } else if (article && article.documentId) {
      const [doc] = await db.select({ text: documents.text }).from(documents).where(eq(documents.id, article.documentId));
      article = { ...article, text: (doc?.text ?? article.text).slice(0, LIMITS.articleChars) };
    }
    const previousQuestion = (r.clarification as { question?: string } | null)?.question ?? null;
    interpretation = await paid((s) =>
      deps.provider.interpret({ kind: r.inputKind as "question", text: r.inputText, article, clarificationAnswer: r.clarificationAnswer, previousQuestion, locale, today }, s),
    );
  }
  await db.update(researchRequests).set({ interpretation, claimText: interpretation.claim.slice(0, 2000), updatedAt: new Date() }).where(eq(researchRequests.id, r.id));
  return interpretation;
}

async function defaultFetch(url: string) {
  const f = await safeFetch(url);
  const e = await extract(f);
  return { finalUrl: f.finalUrl, status: f.status, contentType: f.contentType, byteSize: f.body.length, ...e };
}

/** Retrieves one URL and stores it as a document (also when retrieval fails, so gaps are visible). */
export async function fetchAndStore(db: Db, deps: Pick<PipelineDeps, "provider" | "fetchDocument">, url: string, _signal?: AbortSignal): Promise<DocumentRow> {
  const normalized = normalizeUrl(url) ?? url;
  const fixture = deps.provider.fixtureDocument?.(url);
  try {
    let fetched: Awaited<ReturnType<FetchDocument>>;
    if (fixture) {
      fetched = { finalUrl: url, status: 200, contentType: "text/plain", title: fixture.title, siteName: fixture.siteName, publishedAt: new Date(fixture.publishedAt), language: fixture.language, text: fixture.text, byteSize: fixture.text.length };
    } else if (url.startsWith("fixture:")) {
      throw new FetchRefused("blocked", "fixture_url_without_fixture_provider");
    } else {
      fetched = await (deps.fetchDocument ?? defaultFetch)(url);
    }
    if (fetched.text.length < 40) throw new FetchRefused("unsupported", "no_text");
    const contentHash = sha256(fetched.text);
    const normalizedFinal = normalizeUrl(fetched.finalUrl) ?? normalized;
    const rows = await db.execute<{ id: string }>(sql`
      INSERT INTO documents (url, final_url, normalized_url, title, site_name, published_at, language, content_type, content_hash, simhash, text, byte_size, http_status, fetch_status, synthetic)
      VALUES (${url}, ${fetched.finalUrl}, ${normalizedFinal}, ${fetched.title}, ${fetched.siteName}, ${fetched.publishedAt}, ${fetched.language}, ${fetched.contentType},
              ${contentHash}, ${simhash(fetched.text)}, ${fetched.text}, ${fetched.byteSize}, ${fetched.status}, 'ok', ${Boolean(fixture)})
      ON CONFLICT (normalized_url, content_hash) WHERE content_hash IS NOT NULL
      DO UPDATE SET retrieved_at = now()
      RETURNING id`);
    const [doc] = await db.select().from(documents).where(eq(documents.id, rows.rows[0]!.id));
    return doc!;
  } catch (err) {
    const fr = err instanceof FetchRefused ? err : new FetchRefused("error", err instanceof Error ? err.message.slice(0, 200) : "error");
    const [doc] = await db
      .insert(documents)
      .values({ url, finalUrl: url, normalizedUrl: normalized, fetchStatus: fr.status, fetchError: fr.message, httpStatus: fr.httpStatus ?? null, synthetic: Boolean(fixture) })
      .returning();
    return doc!;
  }
}

async function retrieveSources(db: Db, deps: PipelineDeps, r: Research, discovery: Discovery, signal: AbortSignal) {
  await db.delete(researchDocuments).where(eq(researchDocuments.researchId, r.id));
  const consulted = new Set(discovery.consulted_urls.map((u) => normalizeUrl(u)).filter(Boolean));
  const candidates: { url: string; via: string; stance: string | null }[] = [];
  const article = r.article as { url: string; documentId?: string } | null;
  if (article?.url) candidates.push({ url: article.url, via: "input_url", stance: null });
  const seen = new Set(candidates.map((c) => normalizeUrl(c.url)));
  for (const s of discovery.sources) {
    const n = normalizeUrl(s.url);
    if (!n || seen.has(n)) continue;
    // Only URLs the search tool actually returned are retrieved (when the provider reports them).
    if (consulted.size > 0 && !consulted.has(n)) continue;
    seen.add(n);
    candidates.push({ url: s.url, via: "search", stance: s.stance });
  }
  const selected = candidates.slice(0, POLICY.research.maxDocuments);
  const results: DocumentRow[] = new Array(selected.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, selected.length) }, async () => {
      while (next < selected.length) {
        if (signal.aborted) throw new AppError("deadline_exceeded", 504);
        const i = next++;
        results[i] = await fetchAndStore(db, deps, selected[i]!.url, signal);
      }
    }),
  );
  const ok = results.filter((d) => d.fetchStatus === "ok");
  const groups = independenceGroups(ok.map((d) => ({ id: d.id, normalizedUrl: d.normalizedUrl, contentHash: d.contentHash, simhash: d.simhash })));
  const rowsToInsert = results.map((d, i) => ({
    researchId: r.id,
    documentId: d.id,
    discoveredVia: selected[i]!.via,
    stanceHint: selected[i]!.stance,
    independenceGroup: groups.get(d.id) ?? `x-${d.id.slice(0, 8)}`,
    rank: i,
  }));
  if (rowsToInsert.length) await db.insert(researchDocuments).values(rowsToInsert).onConflictDoNothing();
  return results.map((d, i) => ({ doc: d, group: rowsToInsert[i]!.independenceGroup }));
}

function buildPromptDocuments(docs: { doc: DocumentRow; group: string }[]) {
  const promptDocs: PromptDocument[] = [];
  const validationDocs: ValidationDoc[] = [];
  const unavailable: { url: string; reason: string }[] = [];
  let budget = LIMITS.totalDocumentChars;
  for (const { doc, group } of docs) {
    if (doc.fetchStatus !== "ok" || !doc.text) {
      unavailable.push({ url: doc.url, reason: doc.fetchError ?? doc.fetchStatus });
      continue;
    }
    if (budget <= 1000) {
      unavailable.push({ url: doc.url, reason: "context_limit" });
      continue;
    }
    const text = doc.text.slice(0, Math.min(LIMITS.documentChars, budget));
    budget -= text.length;
    const ref = `D${promptDocs.length + 1}`;
    promptDocs.push({ ref, url: doc.finalUrl, title: doc.title, publisher: doc.siteName, publishedAt: doc.publishedAt?.toISOString().slice(0, 10) ?? null, retrievedAt: doc.retrievedAt.toISOString().slice(0, 10), language: doc.language, text });
    // Quotes are validated against exactly the text the model saw.
    validationDocs.push({ ref, documentId: doc.id, text, independenceGroup: group, language: doc.language });
  }
  return { promptDocs, validationDocs, unavailable };
}

async function completeNotCheckable(db: Db, r: Research, interpretation: Interpretation, provider: ResearchProvider, now: Date) {
  await db.transaction(async (tx) => {
    await tx
      .insert(assessments)
      .values({
        researchId: r.id,
        outcome: "not_checkable",
        claimText: interpretation.claim || r.inputText,
        summary: interpretation.not_checkable_reason || interpretation.kind,
        reasoning: interpretation.not_checkable_reason || interpretation.kind,
        limitations: [],
        asOf: now,
        model: provider.model,
        synthetic: provider.synthetic,
        validation: { rules: ["not_checkable_from_interpretation"], kind: interpretation.kind },
        language: r.locale,
      })
      .onConflictDoNothing();
    const done = await tx
      .update(researchRequests)
      .set({ status: "completed", completedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(researchRequests.id, r.id), eq(researchRequests.status, "interpreting")))
      .returning({ id: researchRequests.id });
    if (done.length) {
      await addEvent(tx, r.id, "completed", "research.event.completed");
      await notify(tx, r.ownerId, "research_completed", `research:${r.id}:completed`, { researchId: r.id });
    }
  });
}

async function completeAssessment(
  db: Db,
  r: Research,
  interpretation: Interpretation,
  raw: RawAssessment,
  docs: ValidationDoc[],
  provider: ResearchProvider,
  locale: Locale,
  now: Date,
) {
  const v = validateAssessment(raw, docs, locale);
  await db.transaction(async (tx) => {
    const [a] = await tx
      .insert(assessments)
      .values({
        researchId: r.id,
        outcome: v.outcome,
        claimText: interpretation.claim,
        summary: v.summary,
        reasoning: v.reasoning,
        limitations: v.limitations,
        conflicts: v.conflicts,
        asOf: now,
        model: provider.model,
        synthetic: provider.synthetic,
        validation: v.report,
        language: locale,
      })
      .onConflictDoNothing()
      .returning({ id: assessments.id });
    if (a && v.citations.length) {
      await tx.insert(assessmentCitations).values(v.citations.map((c) => ({ ...c, assessmentId: a.id })));
    }
    const done = await tx
      .update(researchRequests)
      .set({ status: "completed", completedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(researchRequests.id, r.id), eq(researchRequests.status, "validating")))
      .returning({ id: researchRequests.id });
    if (done.length) {
      await addEvent(tx, r.id, "completed", "research.event.completed");
      await notify(tx, r.ownerId, "research_completed", `research:${r.id}:completed`, { researchId: r.id });
    }
  });
  await updateCost(db, r.id);
}

export async function researchDocumentsFor(db: Db, researchId: string) {
  return db.select().from(researchDocuments).where(eq(researchDocuments.researchId, researchId)).orderBy(asc(researchDocuments.rank));
}
