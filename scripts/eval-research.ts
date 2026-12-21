/**
 * Live research evaluation against curated Polish reference cases (eval/cases.json).
 *
 *   docker compose exec web npm run eval:research                      # all cases
 *   docker compose exec web npm run eval:research -- --limit 3         # first three
 *   docker compose exec web npm run eval:research -- --only nato-year,mmr-autism
 *
 * It runs the real pipeline in-process with purpose "evaluation", so spending counts against the
 * approved budget and is additionally capped at POLICY.budget.evaluationCapUsd (US$5). It stops
 * as soon as the evaluation allowance cannot admit the next paid step. Results (outcomes, cost,
 * latency, validation findings) are written to eval/results/ (git-ignored) and summarised.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/client";
import { assessments, providerCalls, researchRequests, user } from "../src/db/schema";
import { POLICY } from "../src/lib/policy";
import { normalizeInput } from "../src/lib/text";
import { budgetStatus } from "../src/server/budget";
import { runResearch } from "../src/worker/pipeline";
import { createProvider } from "../src/worker/provider";

type Case = { id: string; category: string; kind: "statement" | "question"; text: string; expected: string[]; basis: string };
type Result = {
  id: string;
  category: string;
  expected: string[];
  outcome: string;
  correct: boolean;
  status: string;
  errorCode: string | null;
  costUsd: number;
  latencyMs: number;
  validCitations: number;
  invalidCitationsRemoved: number;
  independentSupporting: number;
  independentContradicting: number;
  downgradedFrom: string | null;
  summary: string | null;
  limitations: string[];
  researchId: string;
};

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main() {
  const db = getDb();
  const file = JSON.parse(readFileSync(new URL("../eval/cases.json", import.meta.url), "utf8")) as { version: string; cases: Case[] };
  let cases = file.cases;
  const only = arg("only");
  if (only) cases = cases.filter((c) => only.split(",").includes(c.id));
  const limit = Number(arg("limit") ?? 0);
  if (limit > 0) cases = cases.slice(0, limit);

  const provider = createProvider();
  const before = await budgetStatus(db);
  if (!before.periodId) throw new Error("No active budget period. Run local:setup first.");
  console.log(`Evaluation ${file.version}: ${cases.length} cases · provider ${provider.name}/${provider.model}${provider.synthetic ? " (SYNTHETIC – software check only)" : ""}`);
  console.log(`Budget: committed $${before.committedUsd.toFixed(4)}, evaluation so far $${before.evaluationUsd.toFixed(4)} of $${POLICY.budget.evaluationCapUsd}`);

  // A technical account owns evaluation research; it has no credentials and publishes nothing.
  await db
    .insert(user)
    .values({ id: "eval_runner", name: "eval_runner", email: "eval-runner@czytoprawda.invalid", emailVerified: true, handle: "eval_runner", bio: "Konto techniczne ewaluacji badań (bez logowania)." })
    .onConflictDoNothing();

  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const results: Result[] = [];
  let stoppedReason: string | null = null;
  for (const c of cases) {
    const [r] = await db
      .insert(researchRequests)
      .values({
        ownerId: "eval_runner",
        idempotencyKey: `eval:${file.version}:${c.id}:${randomUUID()}`,
        inputKind: c.kind,
        inputText: c.text,
        normalizedInput: normalizeInput(c.text),
        locale: "pl",
        synthetic: provider.synthetic,
        deadlineAt: new Date(Date.now() + 15 * 60_000),
      })
      .returning();
    const started = Date.now();
    await runResearch(r!.id, { db, provider, purpose: "evaluation" });
    const latencyMs = Date.now() - started;
    const [done] = await db.select().from(researchRequests).where(eq(researchRequests.id, r!.id));
    const [a] = await db.select().from(assessments).where(eq(assessments.researchId, r!.id));
    const [cost] = await db
      .select({ total: sql<string>`coalesce(sum(coalesce(${providerCalls.costUsd}, ${providerCalls.reservedUsd})), 0)` })
      .from(providerCalls)
      .where(eq(providerCalls.researchId, r!.id));
    const cites = a
      ? ((await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM assessment_citations WHERE assessment_id = ${a.id}`)).rows[0]?.n ?? 0)
      : 0;
    const report = (a?.validation ?? {}) as { dropped?: { reason: string }[]; independentSupporting?: number; independentContradicting?: number; outcomeChangedFrom?: string | null };
    const outcome = done!.status === "completed" ? a!.outcome : done!.status === "needs_clarification" ? "clarification" : `error:${done!.errorCode}`;
    const res: Result = {
      id: c.id,
      category: c.category,
      expected: c.expected,
      outcome,
      correct: c.expected.includes(outcome),
      status: done!.status,
      errorCode: done!.errorCode,
      costUsd: Number(cost?.total ?? 0),
      latencyMs,
      validCitations: cites,
      invalidCitationsRemoved: (report.dropped ?? []).filter((d) => d.reason === "quote_not_found" || d.reason === "unknown_document").length,
      independentSupporting: report.independentSupporting ?? 0,
      independentContradicting: report.independentContradicting ?? 0,
      downgradedFrom: report.outcomeChangedFrom ?? null,
      summary: a?.summary ?? null,
      limitations: a?.limitations ?? [],
      researchId: r!.id,
    };
    results.push(res);
    console.log(
      `${res.correct ? "✓" : "✗"} ${c.id.padEnd(26)} expected ${c.expected.join("|").padEnd(30)} got ${outcome.padEnd(16)} $${res.costUsd.toFixed(4)} ${(latencyMs / 1000).toFixed(1)}s cites ${res.validCitations} removed ${res.invalidCitationsRemoved}`,
    );
    if (done!.errorCode && /budget/.test(done!.errorCode)) {
      stoppedReason = done!.errorCode;
      break;
    }
  }

  const completed = results.filter((r) => !r.outcome.startsWith("error:"));
  const correct = results.filter((r) => r.correct).length;
  const totalCost = results.reduce((s, r) => s + r.costUsd, 0);
  const latencies = completed.map((r) => r.latencyMs).sort((x, y) => x - y);
  const byCategory: Record<string, { n: number; correct: number }> = {};
  for (const r of results) {
    byCategory[r.category] ??= { n: 0, correct: 0 };
    byCategory[r.category]!.n++;
    if (r.correct) byCategory[r.category]!.correct++;
  }
  const accuracy = results.length ? correct / results.length : 0;
  const factual = completed.filter((r) => ["supported", "contradicted", "misleading"].includes(r.outcome));
  const summary = {
    runId,
    casesVersion: file.version,
    provider: `${provider.name}/${provider.model}`,
    synthetic: provider.synthetic,
    attempted: results.length,
    totalCases: cases.length,
    stoppedReason,
    correct,
    accuracy,
    passesThreshold: results.length === cases.length && accuracy >= 0.9,
    byCategory,
    factualConclusionsWithoutValidCitation: factual.filter((r) => r.validCitations === 0).length,
    invalidCitationsRemoved: results.reduce((s, r) => s + r.invalidCitationsRemoved, 0),
    errors: results.filter((r) => r.outcome.startsWith("error:")).map((r) => `${r.id}: ${r.errorCode}`),
    totalCostUsd: totalCost,
    costPerCaseUsd: results.length ? totalCost / results.length : 0,
    costPerCorrectUsd: correct ? totalCost / correct : null,
    latencyMedianS: latencies.length ? latencies[Math.floor(latencies.length / 2)]! / 1000 : null,
    latencyMaxS: latencies.length ? latencies.at(-1)! / 1000 : null,
  };
  mkdirSync(new URL("../eval/results/", import.meta.url), { recursive: true });
  const out = new URL(`../eval/results/${runId}.json`, import.meta.url);
  writeFileSync(out, JSON.stringify({ summary, results }, null, 2));
  console.log("\nSummary:", JSON.stringify(summary, null, 2));
  console.log(`\nSaved ${out.pathname}`);
}

main()
  .catch((err) => {
    console.error("Evaluation failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
