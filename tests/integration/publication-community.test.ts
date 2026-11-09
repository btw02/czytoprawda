import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { claims, documents, opinions, publicEvents } from "@/db/schema";
import { toPublicClaim } from "@/server/api/public-shapes";
import { handleApi } from "@/server/api/http";
import { changeWording, getClaimPage, getSource, searchPublic } from "@/server/claims";
import { addEvidence, decideEvidence, independentEvidenceCounts, listEvidence, opinionDistribution, setOpinion } from "@/server/community";
import { currentVersion, submitReview } from "@/server/governance";
import { publishResearch } from "@/server/publication";
import { submitResearch } from "@/server/research/service";
import { runResearch } from "@/worker/pipeline";
import { FixtureProvider } from "@/worker/provider/fixture";
import { db, ensureBudget, makeCompletedResearch, makePublishedClaim, makeReviewer, makeUser, reviewForm } from "./helpers";

describe("publication", () => {
  it("is explicit and idempotent, even when repeated concurrently", async () => {
    const owner = await makeUser();
    const r = await makeCompletedResearch(owner, "Bałtyk jest morzem śródlądowym");
    const results = await Promise.all([1, 2, 3].map(() => publishResearch(owner, r.id, { topic: "environment" })));
    expect(new Set(results.map((x) => x.claim.id)).size).toBe(1);
    expect(results.filter((x) => x.created).length).toBe(1);
    const events = await db.select().from(publicEvents).where(eq(publicEvents.claimId, results[0]!.claim.id));
    expect(events.filter((e) => e.kind === "claim_published")).toHaveLength(1);
  });

  it("the database refuses to publish research owned by another account", async () => {
    const owner = await makeUser();
    const thief = await makeUser();
    const r = await makeCompletedResearch(owner);
    await expect(
      db.insert(claims).values({ slug: `s${randomUUID().slice(0, 8)}`, publisherId: thief.id, sourceResearchId: r.id, publicationKey: `x:${randomUUID()}`, topic: "other" }),
    ).rejects.toThrow();
  });

  it("public representations never include the private question, research id or account e-mail", async () => {
    const owner = await makeUser();
    const r = await makeCompletedResearch(owner, "Łódź jest trzecim co do wielkości miastem Polski");
    const { claim } = await publishResearch(owner, r.id, { topic: "society" });
    const page = await getClaimPage(claim.slug, null);
    const json = JSON.stringify(toPublicClaim(page!));
    expect(json).not.toContain("PRYWATNE PYTANIE");
    expect(json).not.toContain(r.id);
    expect(json).not.toContain(owner.email);
    const res = await handleApi(new Request(`http://localhost/api/v1/claims/${claim.slug}`), ["claims", claim.slug]);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).not.toContain("PRYWATNE PYTANIE");
    expect(body).not.toContain(r.id);
  });

  it("private research is unreachable through public endpoints and search", async () => {
    await ensureBudget();
    const owner = await makeUser();
    const secret = `Sekretne pytanie ${randomUUID().slice(0, 6)} Zakopane`;
    const { research } = await submitResearch(owner, { kind: "statement", text: secret, idempotencyKey: randomUUID() });
    await runResearch(research.id, { db, provider: new FixtureProvider() });
    const res = await handleApi(new Request(`http://localhost/api/v1/research/${research.id}`), ["research", research.id]);
    expect(res.status).toBe(401);
    const search = await searchPublic(db, secret);
    expect(search.claims.length).toBe(0);
    const docRows = await db.execute<{ document_id: string }>(sql`SELECT document_id FROM research_documents WHERE research_id = ${research.id}`);
    expect(docRows.rows.length).toBeGreaterThan(0);
    for (const d of docRows.rows) expect(await getSource(db, d.document_id)).toBeNull();
    const feed = await handleApi(new Request("http://localhost/api/v1/feed"), ["feed"]);
    expect(await feed.text()).not.toContain(secret);
  });
});

describe("search", () => {
  it("finds Polish text regardless of diacritics, case and common inflections", async () => {
    const owner = await makeUser();
    const tag = randomUUID().slice(0, 6);
    await makePublishedClaim(owner, `Most Łazienkowski w Warszawie spłonął w 2015 roku ${tag}`);
    for (const q of [`most lazienkowski ${tag}`, `MOST ŁAZIENKOWSKI ${tag}`, `warszawa most ${tag}`, `splonal most ${tag}`]) {
      const r = await searchPublic(db, q);
      expect(r.claims.map((c) => c.wording).some((w) => w.includes(tag)), q).toBe(true);
    }
  });
});

describe("community", () => {
  it("changing an opinion does not increase the participant count", async () => {
    const owner = await makeUser();
    const claim = await makePublishedClaim(owner);
    const a = await makeUser();
    const b = await makeUser();
    await setOpinion(a, claim.id, "supported");
    await setOpinion(b, claim.id, "unsure");
    await setOpinion(a, claim.id, "contradicted");
    await setOpinion(a, claim.id, "misleading");
    const { version } = await currentVersion(db, claim.id);
    const d = await opinionDistribution(db, version.id);
    expect(d.participants).toBe(2);
    expect(d.counts).toMatchObject({ misleading: 1, unsure: 1, supported: 0, contradicted: 0 });
    const [row] = await db.select().from(opinions).where(eq(opinions.userId, a.id));
    expect(row!.changeCount).toBe(2);
    expect(d.shares.misleading.low).toBeLessThan(0.5);
    expect(d.shares.misleading.high).toBeGreaterThan(0.5);
  });

  it("a material wording change starts a new version without inherited votes or reviews", async () => {
    const owner = await makeUser();
    const claim = await makePublishedClaim(owner, "Polska ma 38 milionów mieszkańców");
    const voter = await makeUser();
    await setOpinion(voter, claim.id, "supported");
    const reviewer = await makeReviewer();
    await submitReview(reviewer, claim.id, reviewForm("supported"));
    const editor = await makeReviewer();
    await changeWording(editor, claim.id, { wording: "Polska ma 38 milionow mieszkancow", reason: "Poprawka pisowni bez zmiany znaczenia.", material: false });
    let page = await getClaimPage(claim.slug, null);
    expect(page!.distribution.participants).toBe(1);
    expect(page!.decision?.status).toBe("single_review");
    await changeWording(editor, claim.id, { wording: "Polska ma 38 milionów mieszkańców według GUS w 2024 r.", reason: "Doprecyzowanie okresu i źródła danych.", material: true });
    page = await getClaimPage(claim.slug, null);
    expect(page!.current.versionNo).toBe(2);
    expect(page!.distribution.participants).toBe(0);
    expect(page!.decision).toBeNull();
    expect(page!.versions).toHaveLength(2);
    expect(page!.corrections.filter((c) => c.kind === "wording")).toHaveLength(2);
  });

  it("duplicate and syndicated evidence does not multiply support", async () => {
    const owner = await makeUser();
    const claim = await makePublishedClaim(owner);
    const [u1, u2] = [await makeUser(), await makeUser()];
    const e1 = await addEvidence(u1, claim.id, { url: "https://www.example.org/raport?utm_source=x", quote: "Fragment raportu potwierdzający.", stance: "supports", explanation: "Raport potwierdza twierdzenie." });
    const e2 = await addEvidence(u2, claim.id, { url: "http://example.org/raport/", quote: "Fragment raportu potwierdzający.", stance: "supports", explanation: "Ten sam raport." });
    expect(e1.status).toBe("pending");
    expect(e2.status).toBe("duplicate");
    expect(e2.duplicateOf).toBe(e1.id);
    await expect(addEvidence(u1, claim.id, { url: "https://example.org/raport", quote: "Fragment raportu potwierdzający.", stance: "supports", explanation: "Jeszcze raz." })).rejects.toMatchObject({ code: "evidence_already_submitted" });
    const reviewer = await makeReviewer();
    await decideEvidence(reviewer, e1.id, "accepted", "Źródło poprawne.");
    await decideEvidence(reviewer, e2.id, "accepted", "Źródło poprawne.");
    const { version } = await currentVersion(db, claim.id);
    const counts = independentEvidenceCounts(await listEvidence(db, claim.id), version.id);
    expect(counts.acceptedContributions).toBe(2);
    expect(counts.supports).toBe(1);
    await expect(decideEvidence(u1, e1.id, "rejected", "x")).rejects.toMatchObject({ status: 403 });
  });
});

describe("documents", () => {
  it("stores retrieval failures so incomplete coverage is visible", async () => {
    const { fetchAndStore } = await import("@/worker/pipeline");
    const doc = await fetchAndStore(db, { provider: new FixtureProvider(), fetchDocument: async () => { throw new Error("boom"); } }, "https://example.invalid/a");
    expect(doc.fetchStatus).toBe("error");
    const [row] = await db.select().from(documents).where(eq(documents.id, doc.id));
    expect(row!.text).toBeNull();
  });
});
