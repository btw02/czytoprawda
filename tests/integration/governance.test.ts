import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { appeals, challenges, corrections, decisions, rateEvents, reputationEvents } from "@/db/schema";
import { addAssertion, createChallenge, liveDecision, currentVersion, speakerGrade, submitAppealReview, submitReview, voteChallenge, accountSpeaker } from "@/server/governance";
import { addEvidence } from "@/server/community";
import { db, makeEligible, makePublishedClaim, makeReviewer, makeUser, reviewForm } from "./helpers";

async function claimWithSelfAssertion() {
  const publisher = await makeUser();
  const speakerAccount = await makeUser();
  const claim = await makePublishedClaim(publisher);
  await addAssertion(speakerAccount, claim.id, { speakerKind: "self", polarity: "affirms", quote: "Twierdzę, że to prawda.", sourceUrl: "" });
  return { publisher, speakerAccount, claim };
}

describe("official review", () => {
  it("requires two-factor authentication for reviewers", async () => {
    const { claim } = await claimWithSelfAssertion();
    const noTotp = await makeReviewer({ twoFactor: false });
    await expect(submitReview(noTotp, claim.id, reviewForm())).rejects.toMatchObject({ code: "two_factor_required" });
    const plain = await makeUser({ twoFactor: true });
    await expect(submitReview(plain, claim.id, reviewForm())).rejects.toMatchObject({ code: "reviewer_only" });
  });

  it("rejects reviewer conflicts", async () => {
    const reviewerPublisher = await makeReviewer();
    const claim = await makePublishedClaim(reviewerPublisher);
    await expect(submitReview(reviewerPublisher, claim.id, reviewForm())).rejects.toMatchObject({ code: "conflict_of_interest", details: { reasons: ["published_claim"] } });

    const contributor = await makeReviewer();
    await addEvidence(contributor, claim.id, { url: "https://example.org/x", quote: "Wystarczająco długi cytat.", stance: "supports", explanation: "Wyjaśnienie dowodu." });
    await expect(submitReview(contributor, claim.id, reviewForm())).rejects.toMatchObject({ code: "conflict_of_interest" });
  });

  it("shows a single review with its status and confirms only when two reviewers agree", async () => {
    const { claim, speakerAccount } = await claimWithSelfAssertion();
    const [r1, r2, r3] = [await makeReviewer(), await makeReviewer(), await makeReviewer()];
    expect((await submitReview(r1, claim.id, reviewForm("supported"))).status).toBe("single_review");
    const speaker = await accountSpeaker(db, speakerAccount);
    let grade = await speakerGrade(db, speaker.id);
    expect(grade.excludedUnresolved).toBe(1);
    expect(grade.eligible).toBe(0);

    expect((await submitReview(r2, claim.id, reviewForm("contradicted"))).status).toBe("split");
    await expect(submitReview(r2, claim.id, reviewForm("contradicted"))).rejects.toMatchObject({ code: "already_reviewed" });
    const third = await submitReview(r3, claim.id, reviewForm("contradicted"));
    expect(third).toMatchObject({ status: "confirmed", outcome: "contradicted" });

    grade = await speakerGrade(db, speaker.id);
    expect(grade.eligible).toBe(1);
    expect(grade.supported).toBe(0);
    const events = await db.select().from(reputationEvents).where(eq(reputationEvents.speakerId, speaker.id));
    expect(events.map((e) => [e.kind, e.effect])).toEqual([["applied", "inaccurate"]]);

    const extra = await makeReviewer();
    await expect(submitReview(extra, claim.id, reviewForm("supported"))).rejects.toMatchObject({ code: "decision_closed" });
  });
});

describe("challenges and appeals", () => {
  it("escalates exactly once under concurrent votes, pauses reputation, and resolves only through independent reviewers", async () => {
    const { claim, speakerAccount } = await claimWithSelfAssertion();
    const [r1, r2] = [await makeReviewer(), await makeReviewer()];
    await submitReview(r1, claim.id, reviewForm("supported"));
    await submitReview(r2, claim.id, reviewForm("supported"));
    const speaker = await accountSpeaker(db, speakerAccount);
    expect((await speakerGrade(db, speaker.id)).eligible).toBe(1);

    // Three other checks to give voters accepted evidence history.
    const host = await makeUser();
    const others = [await makePublishedClaim(host), await makePublishedClaim(host), await makePublishedClaim(host)];
    const creator = await makeUser();
    await makeEligible(creator, others);
    const challenge = await createChallenge(creator, claim.id, { explanation: "Nowe dowody wskazują, że decyzja była błędna i należy ją zbadać.", evidence: [{ url: "https://example.org/nowe", quote: "Nowy dowód." }] });

    const voters = [];
    for (let i = 0; i < 14; i++) {
      const v = await makeUser();
      await makeEligible(v, others);
      voters.push(v);
    }
    const ineligible = await makeUser({ ageDays: 1 });
    const results = await Promise.allSettled([...voters.map((v) => voteChallenge(v, challenge.id, true)), voteChallenge(ineligible, challenge.id, true)]);
    const escalations = results.filter((r) => r.status === "fulfilled" && r.value.escalated).length;
    expect(escalations).toBe(1);
    const rejectedAfterClose = results.filter((r) => r.status === "rejected");
    for (const r of rejectedAfterClose) expect((r as PromiseRejectedResult).reason).toMatchObject({ code: "challenge_closed" });

    const appealRows = await db.select().from(appeals).where(eq(appeals.challengeId, challenge.id));
    expect(appealRows).toHaveLength(1);
    const appeal = appealRows[0]!;
    const [ch] = await db.select().from(challenges).where(eq(challenges.id, challenge.id));
    expect(ch!.status).toBe("escalated");
    expect(ch!.supportEligible).toBeGreaterThanOrEqual(10);
    const [d] = await db.select().from(decisions).where(eq(decisions.id, appeal.decisionId));
    expect(d!.status).toBe("disputed");
    const paused = await db.select().from(reputationEvents).where(and(eq(reputationEvents.decisionId, d!.id), eq(reputationEvents.kind, "paused")));
    expect(paused).toHaveLength(1);

    // Disputed decisions are excluded from grades.
    let grade = await speakerGrade(db, speaker.id);
    expect(grade.eligible).toBe(0);
    expect(grade.excludedDisputed).toBe(1);

    // Original reviewers and challenge voters cannot resolve the appeal.
    await expect(submitAppealReview(r1, appeal.id, { ...reviewForm("supported"), verdict: "uphold" })).rejects.toMatchObject({ code: "conflict_of_interest", details: { reasons: ["original_reviewer"] } });
    const voterReviewer = voters[0]!;
    await db.execute(sql`UPDATE "user" SET role = 'reviewer', two_factor_enabled = true WHERE id = ${voterReviewer.id}`);
    await expect(submitAppealReview({ ...voterReviewer, role: "reviewer", twoFactorEnabled: true }, appeal.id, { ...reviewForm("supported"), verdict: "uphold" })).rejects.toMatchObject({ code: "conflict_of_interest" });

    // Independent reviewers disagree: the case stays disputed and paused.
    const [a1, a2, a3] = [await makeReviewer(), await makeReviewer(), await makeReviewer()];
    expect((await submitAppealReview(a1, appeal.id, { ...reviewForm("supported"), verdict: "uphold" })).status).toBe("open");
    expect((await submitAppealReview(a2, appeal.id, { ...reviewForm("contradicted"), verdict: "overturn" })).status).toBe("open");
    expect((await liveDecision(db, (await currentVersion(db, claim.id)).version.id))!.status).toBe("disputed");

    // A second independent overturn reverses the decision and recalculates the grade.
    expect((await submitAppealReview(a3, appeal.id, { ...reviewForm("contradicted"), verdict: "overturn" })).status).toBe("overturned");
    const live = (await liveDecision(db, (await currentVersion(db, claim.id)).version.id))!;
    expect(live).toMatchObject({ status: "confirmed", outcome: "contradicted", round: 2 });
    const [old] = await db.select().from(decisions).where(eq(decisions.id, d!.id));
    expect(old!.status).toBe("reversed");
    grade = await speakerGrade(db, speaker.id);
    expect(grade).toMatchObject({ eligible: 1, supported: 0, excludedDisputed: 0 });
    const kinds = (await db.select().from(reputationEvents).where(eq(reputationEvents.speakerId, speaker.id))).map((e) => `${e.kind}:${e.effect}`);
    expect(kinds.sort()).toEqual(["applied:accurate", "applied:inaccurate", "paused:accurate", "reversed:accurate"].sort());
    const corr = await db.select().from(corrections).where(eq(corrections.claimId, claim.id));
    expect(corr.some((c) => c.kind === "decision_reversal")).toBe(true);
  });

  it("an upheld appeal resumes the original decision's effects", async () => {
    const { claim, speakerAccount } = await claimWithSelfAssertion();
    await submitReview(await makeReviewer(), claim.id, reviewForm("supported"));
    await submitReview(await makeReviewer(), claim.id, reviewForm("supported"));
    const creator = await makeUser();
    const challenge = await createChallenge(creator, claim.id, { explanation: "Wyjaśnienie wątpliwości dotyczących tej decyzji recenzentów.", evidence: [{ url: "https://example.org/a" }] });
    const { openAppeal } = await import("@/server/governance");
    const opener = await makeReviewer();
    const { appealId } = await openAppeal(opener, challenge.id, "Mocne dowody mniejszości wymagają niezależnej oceny.");
    const speaker = await accountSpeaker(db, speakerAccount);
    expect((await speakerGrade(db, speaker.id)).excludedDisputed).toBe(1);
    await submitAppealReview(await makeReviewer(), appealId!, { ...reviewForm("supported"), verdict: "uphold" });
    expect((await submitAppealReview(await makeReviewer(), appealId!, { ...reviewForm("supported"), verdict: "uphold" })).status).toBe("upheld");
    expect(await speakerGrade(db, speaker.id)).toMatchObject({ eligible: 1, supported: 1, excludedDisputed: 0 });
  });
});

describe("reliability grades", () => {
  it("gives no grade below 20 resolved assertions and counts repeated assertions once", async () => {
    const speakerAccount = await makeUser();
    const publisher = await makeUser();
    const [r1, r2] = [await makeReviewer(), await makeReviewer()];
    const speaker = await accountSpeaker(db, speakerAccount);
    for (let i = 0; i < 19; i++) {
      const claim = await makePublishedClaim(publisher);
      await addAssertion(speakerAccount, claim.id, { speakerKind: "self", polarity: "affirms", quote: "Moje twierdzenie.", sourceUrl: "" });
      const again = await addAssertion(speakerAccount, claim.id, { speakerKind: "self", polarity: "affirms", quote: "Powtarzam to samo.", sourceUrl: "" });
      expect(again.repeated).toBe(true);
      await db.delete(rateEvents).where(eq(rateEvents.userId, speakerAccount.id)); // stay under the daily limit
      await submitReview(r1, claim.id, reviewForm(i < 15 ? "supported" : "contradicted"));
      await submitReview(r2, claim.id, reviewForm(i < 15 ? "supported" : "contradicted"));
    }
    let grade = await speakerGrade(db, speaker.id);
    expect(grade).toMatchObject({ band: "insufficient_history", eligible: 19, share: null });

    const last = await makePublishedClaim(publisher);
    await addAssertion(speakerAccount, last.id, { speakerKind: "self", polarity: "affirms", quote: "Ostatnie.", sourceUrl: "" });
    await submitReview(r1, last.id, reviewForm("supported"));
    await submitReview(r2, last.id, reviewForm("supported"));
    grade = await speakerGrade(db, speaker.id);
    expect(grade.eligible).toBe(20);
    expect(grade.share).toBeCloseTo(16 / 20);
    expect(grade.band).toBe("mixed");
  });
});
