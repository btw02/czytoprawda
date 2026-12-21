import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { assessments, budgetPeriods, claims, evidenceContributions, researchRequests, user } from "@/db/schema";
import { publishResearch } from "@/server/publication";
import { loadViewer, type Role, type Viewer } from "@/server/viewer";

export const db = getDb();
let counter = 0;

export async function makeUser(opts: { role?: Role; twoFactor?: boolean; ageDays?: number; handle?: string } = {}): Promise<Viewer> {
  const id = `u_${randomUUID().replace(/-/g, "")}`;
  const handle = opts.handle ?? `t${Date.now().toString(36)}${(counter++).toString(36)}`;
  const created = new Date(Date.now() - (opts.ageDays ?? 30) * 86400_000);
  await db.insert(user).values({
    id,
    name: handle,
    email: `${handle}@example.test`,
    emailVerified: true,
    createdAt: created,
    updatedAt: created,
    handle,
    role: opts.role ?? "user",
    twoFactorEnabled: opts.twoFactor ?? false,
  });
  return (await loadViewer(db, id))!;
}

export const makeReviewer = (opts: { twoFactor?: boolean } = {}) => makeUser({ role: "reviewer", twoFactor: opts.twoFactor ?? true });

export async function ensureBudget(capUsd = 20, limitUsd = 25) {
  await db.delete(budgetPeriods);
  await db.insert(budgetPeriods).values({
    id: `test-${randomUUID()}`,
    label: "test",
    startsAt: new Date(Date.now() - 3600_000),
    endsAt: new Date(Date.now() + 30 * 86400_000),
    limitUsd: String(limitUsd),
    admissionCapUsd: String(capUsd),
    approvedBy: "test",
  });
}

/** A completed private research request with an assessment, owned by `owner`. */
export async function makeCompletedResearch(owner: Viewer, wording = `Twierdzenie testowe ${randomUUID().slice(0, 8)}`, outcome = "supported") {
  const [r] = await db
    .insert(researchRequests)
    .values({
      ownerId: owner.id,
      idempotencyKey: randomUUID(),
      inputKind: "statement",
      inputText: `PRYWATNE PYTANIE ${wording}`,
      normalizedInput: wording.toLowerCase(),
      status: "completed",
      claimText: wording,
      interpretation: { topic: "other", time_period: "" },
      deadlineAt: new Date(Date.now() + 600_000),
      completedAt: new Date(),
      synthetic: true,
    })
    .returning();
  await db.insert(assessments).values({
    researchId: r!.id,
    outcome,
    claimText: wording,
    summary: "Podsumowanie testowe.",
    reasoning: "Uzasadnienie testowe.",
    asOf: new Date(),
    model: "fixture",
    synthetic: true,
    validation: {},
  });
  return r!;
}

export async function makePublishedClaim(publisher: Viewer, wording?: string) {
  const r = await makeCompletedResearch(publisher, wording);
  const { claim } = await publishResearch(publisher, r.id, { topic: "other" });
  return claim;
}

/** Meets the trial eligibility rule: old enough, with 5 accepted contributions across 3 checks. */
export async function makeEligible(v: Viewer, claimsForEvidence: { id: string }[]) {
  await db.update(user).set({ createdAt: new Date(Date.now() - 8 * 86400_000) }).where(eq(user.id, v.id));
  const spread = [0, 0, 1, 1, 2];
  for (let i = 0; i < spread.length; i++) {
    const c = claimsForEvidence[spread[i]!]!;
    const [cv] = (await db.execute<{ id: string }>(sql`SELECT id FROM claim_versions WHERE claim_id = ${c.id} ORDER BY version_no DESC LIMIT 1`)).rows;
    await db.insert(evidenceContributions).values({
      claimId: c.id,
      claimVersionId: cv!.id,
      userId: v.id,
      url: `https://example.org/${v.handle}/${i}`,
      normalizedUrl: `example.org/${v.handle}/${i}`,
      quote: "Cytat testowy wystarczająco długi.",
      stance: "context",
      explanation: "Wyjaśnienie testowe.",
      status: "accepted",
    });
  }
}

export const reviewForm = (outcome: "supported" | "contradicted" | "misleading" | "insufficient" | "not_checkable" = "supported") => ({
  outcome,
  claimStatement: "Twierdzenie w rozumieniu recenzenta.",
  evidence: [{ url: "https://example.org/dowod", quote: "Fragment dowodu." }],
  contraryEvidence: [],
  reasoning: "Uzasadnienie recenzji wystarczająco długie.",
});

export async function claimRow(id: string) {
  return (await db.select().from(claims).where(eq(claims.id, id)))[0]!;
}
