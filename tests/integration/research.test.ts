import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assessmentCitations, assessments, budgetPeriods, providerCalls, researchRequests } from "@/db/schema";
import { budgetStatus, reserve, settle } from "@/server/budget";
import { answerClarification, getResearch, retryResearch, submitResearch } from "@/server/research/service";
import { runResearch } from "@/worker/pipeline";
import { FixtureProvider } from "@/worker/provider/fixture";
import { db, ensureBudget, makeUser } from "./helpers";

/** Fixture behaviour with real model pricing, so reservations and charges are non-zero. */
class PricedFixture extends FixtureProvider {
  override readonly model: string = "gpt-6.1-sol";
  calls: string[] = [];
  override async interpret(...a: Parameters<FixtureProvider["interpret"]>) {
    this.calls.push("interpret");
    return super.interpret(...a);
  }
  override async discover(...a: Parameters<FixtureProvider["discover"]>) {
    this.calls.push("discover");
    return super.discover(...a);
  }
  override async assess(...a: Parameters<FixtureProvider["assess"]>) {
    this.calls.push("assess");
    return super.assess(...a);
  }
}

const env = { ...process.env };
beforeEach(async () => ensureBudget(20, 25));
afterEach(() => {
  process.env = { ...env };
});

async function submit(owner: Awaited<ReturnType<typeof makeUser>>, text: string, key = randomUUID()) {
  return (await submitResearch(owner, { kind: "statement", text, idempotencyKey: key })).research;
}

describe("submission", () => {
  it("duplicate submissions with one idempotency key create one research request and one job", async () => {
    const owner = await makeUser();
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 6 }, () => submitResearch(owner, { kind: "statement", text: "Wisła jest najdłuższą rzeką w Polsce", idempotencyKey: key })));
    const ids = new Set(results.map((r) => r.research.id));
    expect(ids.size).toBe(1);
    const id = [...ids][0]!;
    const jobs = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'research' AND data->>'researchId' = ${id}`);
    expect(jobs.rows[0]!.n).toBe(1);
  });

  it("reuses the owner's own recent completed research for the same input", async () => {
    const owner = await makeUser();
    const first = await submit(owner, "Toruń leży nad Wisłą");
    await runResearch(first.id, { db, provider: new FixtureProvider() });
    const again = await submitResearch(owner, { kind: "statement", text: "  toruń LEŻY nad wisłą ", idempotencyKey: randomUUID() });
    expect(again.reused).toBe("own");
    expect(again.research.id).toBe(first.id);
    const refreshed = await submitResearch(owner, { kind: "statement", text: "Toruń leży nad Wisłą", idempotencyKey: randomUUID(), refresh: true });
    expect(refreshed.reused).toBe("none");
  });

  it("refuses new research when credentials are missing or the budget is exhausted", async () => {
    const owner = await makeUser();
    process.env.RESEARCH_PROVIDER = "openai";
    delete process.env.OPENAI_API_KEY;
    await expect(submit(owner, "Brak klucza API")).rejects.toMatchObject({ code: "provider_not_configured" });
    process.env.OPENAI_API_KEY = "sk-test-not-used";
    await db.update(budgetPeriods).set({ admissionCapUsd: "0.5" });
    await expect(submit(owner, "Za mały budżet")).rejects.toMatchObject({ code: "budget_exhausted" });
    await db.delete(budgetPeriods);
    await expect(submit(owner, "Brak okresu budżetowego")).rejects.toMatchObject({ code: "budget_period_missing" });
  });

  it("concurrent reservations cannot exceed the admission cap", async () => {
    await ensureBudget(1.0, 25);
    const attempts = await Promise.allSettled(
      Array.from({ length: 40 }, () => reserve(db, { researchId: null, purpose: "research", stage: "interpret", attempt: 1, provider: "test", model: "test", amountUsd: 0.1 })),
    );
    const ok = attempts.filter((a) => a.status === "fulfilled");
    expect(ok.length).toBe(10);
    const s = await budgetStatus(db);
    expect(s.reservedUsd).toBeCloseTo(1.0);
    for (const a of ok) await settle(db, (a as PromiseFulfilledResult<string>).value, { status: "succeeded", usage: { inputTokens: 1, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 1, reasoningTokens: 0, webSearchCalls: 0 }, costUsd: 0.01, latencyMs: 1, output: {} });
    const after = await budgetStatus(db);
    expect(after.reservedUsd).toBeCloseTo(0);
    expect(after.committedUsd).toBeCloseTo(0.1);
  });
});

describe("pipeline", () => {
  it("completes with validated citations: invented quotes are removed and copies count once", async () => {
    const owner = await makeUser();
    const r = await submit(owner, "Kopernik urodził się w Toruniu w 1473 roku");
    await runResearch(r.id, { db, provider: new FixtureProvider() });
    const view = await getResearch(owner, r.id);
    expect(view.research.status).toBe("completed");
    expect(view.assessment!.outcome).toBe("supported");
    const report = view.assessment!.validation as { dropped: { reason: string }[]; independentSupporting: number };
    expect(report.dropped.some((d) => d.reason === "quote_not_found")).toBe(true);
    expect(report.independentSupporting).toBe(1);
    const cites = await db.select().from(assessmentCitations).where(eq(assessmentCitations.assessmentId, view.assessment!.id));
    expect(cites.length).toBe(2);
    expect(new Set(cites.map((c) => c.independenceGroup)).size).toBe(1);
    for (const c of cites) expect(c.quote).not.toContain("nie występuje");
    expect(view.assessment!.synthetic).toBe(true);
  });

  it("asks for clarification, then continues after the answer", async () => {
    const owner = await makeUser();
    const r = await submit(owner, "Wczoraj prezydent podpisał ustawę");
    await runResearch(r.id, { db, provider: new FixtureProvider() });
    expect((await getResearch(owner, r.id)).research.status).toBe("needs_clarification");
    await answerClarification(owner, r.id, "8 listopada 2026");
    await runResearch(r.id, { db, provider: new FixtureProvider() });
    const done = await getResearch(owner, r.id);
    expect(done.research.status).toBe("completed");
    expect(done.research.pass).toBe(2);
  });

  it("recognises opinions as not fact-checkable", async () => {
    const owner = await makeUser();
    const r = await submit(owner, "Pierogi to najlepsze danie na świecie");
    await runResearch(r.id, { db, provider: new FixtureProvider() });
    const v = await getResearch(owner, r.id);
    expect(v.research.status).toBe("completed");
    expect(v.assessment!.outcome).toBe("not_checkable");
  });

  it("completes with insufficient evidence when nothing is found", async () => {
    const owner = await makeUser();
    const r = await submit(owner, "brak-dowodow Tajemnicze zdarzenie w Pcimiu");
    await runResearch(r.id, { db, provider: new FixtureProvider() });
    expect((await getResearch(owner, r.id)).assessment!.outcome).toBe("insufficient");
  });

  it("records a definite provider failure as a recoverable error and releases the reservation", async () => {
    const owner = await makeUser();
    const r = await submit(owner, "awaria-dostawcy Test błędu");
    const provider = new PricedFixture();
    await runResearch(r.id, { db, provider });
    const v = await getResearch(owner, r.id);
    expect(v.research.status).toBe("failed");
    expect(v.research.errorCode).toBe("provider_error");
    const s = await budgetStatus(db);
    expect(s.reservedUsd).toBeCloseTo(0);
    const failed = await db.select().from(providerCalls).where(and(eq(providerCalls.researchId, r.id), eq(providerCalls.stage, "discover")));
    expect(failed[0]!.status).toBe("failed");
    expect(Number(failed[0]!.costUsd)).toBe(0);
  });

  it("charges an uncertain call at its reserved maximum and does not replay it", async () => {
    const owner = await makeUser();
    const r = await submit(owner, "zawieszenie Test niepewnego wyniku");
    const provider = new PricedFixture();
    await runResearch(r.id, { db, provider });
    const v = await getResearch(owner, r.id);
    expect(v.research.status).toBe("interrupted");
    const [call] = await db.select().from(providerCalls).where(and(eq(providerCalls.researchId, r.id), eq(providerCalls.stage, "assess")));
    expect(call!.status).toBe("uncertain");
    expect(Number(call!.costUsd)).toBeCloseTo(Number(call!.reservedUsd));
    expect(Number(call!.costUsd)).toBeGreaterThan(0);
    // Running the job again (e.g. a queue retry) must not call the provider again.
    const before = provider.calls.length;
    await runResearch(r.id, { db, provider });
    expect(provider.calls.length).toBe(before);
  });

  it("after a crash during a paid call, reconciles instead of repeating it; the owner may retry explicitly", async () => {
    const owner = await makeUser();
    const r = await submit(owner, "Gdańsk leży nad Morzem Bałtyckim");
    await db.update(researchRequests).set({ status: "interpreting" }).where(eq(researchRequests.id, r.id));
    // Simulate a worker that reserved and sent the request, then died.
    await reserve(db, { researchId: r.id, purpose: "research", stage: "interpret", attempt: 1, provider: "openai", model: "gpt-6.1-sol", amountUsd: 0.08 });
    const provider = new PricedFixture();
    await runResearch(r.id, { db, provider });
    expect(provider.calls).toEqual([]);
    const v = await getResearch(owner, r.id);
    expect(v.research.status).toBe("interrupted");
    expect(v.research.errorCode).toBe("uncertain_provider_call");
    expect((await budgetStatus(db)).reservedUsd).toBeCloseTo(0);

    await retryResearch(owner, r.id);
    await runResearch(r.id, { db, provider });
    expect((await getResearch(owner, r.id)).research.status).toBe("completed");
    expect(provider.calls).toEqual(["interpret", "discover", "assess"]);
  });

  it("resumes from a stored paid result instead of paying for it again", async () => {
    const owner = await makeUser();
    const r = await submit(owner, "Kraków był stolicą Polski");
    const provider = new PricedFixture();
    const stored = (await new FixtureProvider().interpret({ kind: "statement", text: r.inputText, article: null, clarificationAnswer: null, previousQuestion: null, locale: "pl", today: "2026-11-09" })).output;
    await db.update(researchRequests).set({ status: "interpreting" }).where(eq(researchRequests.id, r.id));
    const callId = await reserve(db, { researchId: r.id, purpose: "research", stage: "interpret", attempt: 1, provider: "openai", model: "gpt-6.1-sol", amountUsd: 0.08 });
    await settle(db, callId, { status: "succeeded", usage: { inputTokens: 100, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 50, reasoningTokens: 0, webSearchCalls: 0 }, costUsd: 0.0007, latencyMs: 5, output: stored });
    await runResearch(r.id, { db, provider });
    expect(provider.calls).toEqual(["discover", "assess"]);
    const v = await getResearch(owner, r.id);
    expect(v.research.status).toBe("completed");
    expect(Number(v.research.costUsd)).toBeGreaterThan(0);
  });

  it("fails research whose deadline passed, so nothing waits forever", async () => {
    const owner = await makeUser();
    const r = await submit(owner, "Termin minął");
    await db.update(researchRequests).set({ deadlineAt: new Date(Date.now() - 1000) }).where(eq(researchRequests.id, r.id));
    const v = await getResearch(owner, r.id);
    expect(v.research.status).toBe("failed");
    expect(v.research.errorCode).toBe("deadline_exceeded");
  });
});

describe("private research ownership", () => {
  it("another account cannot read, change or publish private research", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const r = await submit(owner, "Prywatne pytanie właściciela");
    await expect(getResearch(other, r.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(retryResearch(other, r.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(answerClarification(other, r.id, "x")).rejects.toMatchObject({ code: "not_found" });
    const { publishResearch } = await import("@/server/publication");
    await runResearch(r.id, { db, provider: new FixtureProvider() });
    await expect(publishResearch(other, r.id, { topic: "other" })).rejects.toMatchObject({ code: "not_found" });
    const [a] = await db.select().from(assessments).where(eq(assessments.researchId, r.id));
    expect(a!.claimVersionId).toBeNull();
  });
});
