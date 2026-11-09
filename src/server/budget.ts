/**
 * Spending controls (PLAN.md "Costs and failures").
 *
 * Every paid provider request first reserves its maximum possible cost while holding a row lock
 * on the active budget period, so concurrent jobs cannot overshoot the admission cap. When the
 * request finishes, the reservation is replaced by the measured cost. A request whose outcome is
 * unknown (crash, timeout after sending) is charged at its reserved maximum and never replayed
 * automatically.
 */
import { and, desc, eq, gt, lte, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "@/db/client";
import { budgetPeriods, providerCalls } from "@/db/schema";
import { POLICY } from "@/lib/policy";
import { round6, type Usage } from "@/lib/pricing";
import { AppError, conflict, invalid } from "./errors";
import { requireOwner, type Viewer } from "./viewer";

const num = (v: string | number | null | undefined) => Number(v ?? 0);

export async function activePeriod(db: DbOrTx, now = new Date()) {
  const [p] = await db
    .select()
    .from(budgetPeriods)
    .where(and(lte(budgetPeriods.startsAt, now), gt(budgetPeriods.endsAt, now)))
    .orderBy(desc(budgetPeriods.startsAt))
    .limit(1);
  return p ?? null;
}

/** Creates the approved first-month evaluation period if no period exists yet. Idempotent. */
export async function ensureInitialPeriod(db: DbOrTx, approvedBy: string, now = new Date()) {
  const ends = new Date(now);
  ends.setUTCMonth(ends.getUTCMonth() + 1);
  await db
    .insert(budgetPeriods)
    .values({
      id: "evaluation-month-1",
      label: "Pierwszy miesiąc lokalnej ewaluacji / first month of local evaluation",
      startsAt: now,
      endsAt: ends,
      limitUsd: String(POLICY.budget.initialLimitUsd),
      admissionCapUsd: String(POLICY.budget.admissionCapUsd),
      approvedBy,
    })
    .onConflictDoNothing();
}

export type BudgetStatus = {
  periodId: string | null;
  label: string | null;
  endsAt: Date | null;
  limitUsd: number;
  admissionCapUsd: number;
  committedUsd: number;
  reservedUsd: number;
  availableUsd: number;
  evaluationUsd: number;
  open: boolean;
};

export async function budgetStatus(db: DbOrTx): Promise<BudgetStatus> {
  const p = await activePeriod(db);
  if (!p) {
    return { periodId: null, label: null, endsAt: null, limitUsd: 0, admissionCapUsd: 0, committedUsd: 0, reservedUsd: 0, availableUsd: 0, evaluationUsd: 0, open: false };
  }
  const [ev] = await db
    .select({ total: sql<string>`coalesce(sum(coalesce(${providerCalls.costUsd}, ${providerCalls.reservedUsd})), 0)` })
    .from(providerCalls)
    .where(and(eq(providerCalls.periodId, p.id), eq(providerCalls.purpose, "evaluation")));
  const committed = num(p.committedUsd);
  const reserved = num(p.reservedUsd);
  const cap = num(p.admissionCapUsd);
  return {
    periodId: p.id,
    label: p.label,
    endsAt: p.endsAt,
    limitUsd: num(p.limitUsd),
    admissionCapUsd: cap,
    committedUsd: committed,
    reservedUsd: reserved,
    availableUsd: round6(Math.max(0, cap - committed - reserved)),
    evaluationUsd: num(ev?.total),
    open: committed + reserved < cap,
  };
}

/** Non-binding admission check used before queueing work; the binding check is `reserve`. */
export async function assertCanAdmit(db: DbOrTx, amountUsd: number): Promise<void> {
  const s = await budgetStatus(db);
  if (!s.periodId) throw new AppError("budget_period_missing", 503);
  const used = s.committedUsd + s.reservedUsd;
  if (used >= s.admissionCapUsd || used + amountUsd > s.admissionCapUsd + 1e-9) {
    throw new AppError("budget_exhausted", 503, { availableUsd: s.availableUsd });
  }
}

export type ReserveInput = {
  researchId: string | null;
  purpose: "research" | "evaluation";
  stage: string;
  attempt: number;
  provider: string;
  model: string;
  amountUsd: number;
};

export async function reserve(db: Db, input: ReserveInput): Promise<string> {
  return db.transaction(async (tx) => {
    const period = await activePeriod(tx);
    if (!period) throw new AppError("budget_period_missing", 503);
    const [locked] = await tx.select().from(budgetPeriods).where(eq(budgetPeriods.id, period.id)).for("update");
    if (!locked) throw new AppError("budget_period_missing", 503);
    const committed = num(locked.committedUsd);
    const reserved = num(locked.reservedUsd);
    const cap = num(locked.admissionCapUsd);
    // New paid work stops once committed + reserved reaches the cap (PLAN.md: US$20 of US$25).
    if (committed + reserved >= cap - 1e-9 || committed + reserved + input.amountUsd > cap + 1e-9) {
      throw new AppError("budget_exhausted", 503, { availableUsd: round6(num(locked.admissionCapUsd) - committed - reserved) });
    }
    if (input.purpose === "evaluation") {
      const [ev] = await tx
        .select({ total: sql<string>`coalesce(sum(coalesce(${providerCalls.costUsd}, ${providerCalls.reservedUsd})), 0)` })
        .from(providerCalls)
        .where(and(eq(providerCalls.periodId, locked.id), eq(providerCalls.purpose, "evaluation")));
      if (num(ev?.total) + input.amountUsd > POLICY.budget.evaluationCapUsd + 1e-9) {
        throw new AppError("evaluation_budget_exhausted", 503);
      }
    }
    const [call] = await tx
      .insert(providerCalls)
      .values({
        researchId: input.researchId,
        purpose: input.purpose,
        stage: input.stage,
        attempt: input.attempt,
        provider: input.provider,
        model: input.model,
        periodId: locked.id,
        reservedUsd: String(input.amountUsd),
      })
      .returning({ id: providerCalls.id });
    await tx
      .update(budgetPeriods)
      .set({ reservedUsd: sql`${budgetPeriods.reservedUsd} + ${String(input.amountUsd)}::numeric` })
      .where(eq(budgetPeriods.id, locked.id));
    return call!.id;
  });
}

export type Settlement =
  | { status: "succeeded"; usage: Usage; costUsd: number; responseId?: string; latencyMs: number; output: unknown }
  | { status: "failed"; errorCode: string; latencyMs: number; usage?: Usage; costUsd?: number }
  | { status: "uncertain"; errorCode: string; latencyMs?: number };

/**
 * Replaces a reservation by its final cost. Idempotent: settling a call that is no longer
 * "started" changes nothing and returns false.
 */
export async function settle(db: Db, callId: string, s: Settlement): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [peek] = await tx.select({ periodId: providerCalls.periodId }).from(providerCalls).where(eq(providerCalls.id, callId));
    if (!peek) return false;
    await tx.select({ id: budgetPeriods.id }).from(budgetPeriods).where(eq(budgetPeriods.id, peek.periodId)).for("update");
    const [call] = await tx.select().from(providerCalls).where(eq(providerCalls.id, callId)).for("update");
    if (!call || call.status !== "started") return false;
    const reserved = num(call.reservedUsd);
    // Uncertain requests are charged at the reserved maximum: the provider may have billed them.
    const cost =
      s.status === "uncertain" ? reserved : s.status === "failed" ? round6(s.costUsd ?? 0) : round6(s.costUsd);
    const basis =
      s.status === "uncertain" ? "reserved_maximum_unknown_outcome" : s.status === "failed" ? "failed_request" : "reported_usage";
    const usage = "usage" in s ? s.usage : undefined;
    await tx
      .update(providerCalls)
      .set({
        status: s.status,
        costUsd: String(cost),
        costBasis: basis,
        responseId: s.status === "succeeded" ? (s.responseId ?? null) : null,
        inputTokens: usage?.inputTokens ?? null,
        cachedTokens: usage?.cachedTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        reasoningTokens: usage?.reasoningTokens ?? null,
        toolCalls: usage?.webSearchCalls ?? null,
        errorCode: s.status === "succeeded" ? null : s.errorCode,
        latencyMs: s.latencyMs ?? null,
        output: s.status === "succeeded" ? (s.output as object) : null,
        finishedAt: new Date(),
      })
      .where(eq(providerCalls.id, callId));
    await tx
      .update(budgetPeriods)
      .set({
        reservedUsd: sql`greatest(0, ${budgetPeriods.reservedUsd} - ${String(reserved)}::numeric)`,
        committedUsd: sql`${budgetPeriods.committedUsd} + ${String(cost)}::numeric`,
      })
      .where(eq(budgetPeriods.id, call.periodId));
    return true;
  });
}

/** Marks every still-"started" call of a research request as uncertain. Returns how many. */
export async function reconcileStartedCalls(db: Db, researchId: string): Promise<number> {
  const started = await db
    .select({ id: providerCalls.id })
    .from(providerCalls)
    .where(and(eq(providerCalls.researchId, researchId), eq(providerCalls.status, "started")));
  let n = 0;
  for (const c of started) if (await settle(db, c.id, { status: "uncertain", errorCode: "outcome_unknown_after_interruption" })) n++;
  return n;
}

/**
 * Approves a new budget period. Only the owner can do this, only when no period is active, and
 * only with an explicit typed confirmation, so spending never increases automatically.
 */
export async function createBudgetPeriod(
  viewer: Viewer | null,
  input: { limitUsd: number; admissionCapUsd: number; days: number; confirmation: string },
  db: DbOrTx,
) {
  const owner = requireOwner(viewer);
  if (input.admissionCapUsd > input.limitUsd) throw invalid("cap_above_limit");
  const expected = `APPROVE ${input.limitUsd} USD`;
  if (input.confirmation.trim() !== expected) throw invalid("confirmation_mismatch", { expected });
  if (await activePeriod(db)) throw conflict("period_active");
  const now = new Date();
  const id = `period-${now.toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}`;
  await db.insert(budgetPeriods).values({
    id,
    label: `Approved by ${owner.handle}`,
    startsAt: now,
    endsAt: new Date(now.getTime() + input.days * 86400_000),
    limitUsd: String(input.limitUsd),
    admissionCapUsd: String(input.admissionCapUsd),
    approvedBy: `owner:${owner.handle}`,
  });
  return { id };
}
