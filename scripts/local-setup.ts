/**
 * One-time local setup (run inside the web container):
 *   docker compose exec web npm run local:setup
 *
 * 1. Creates the owner account interactively (or from SETUP_OWNER_* variables for automated tests).
 * 2. Opens the user-approved first-month evaluation budget (US$25, admission cap US$20).
 * 3. Optionally loads demonstration records. Every demonstration record is marked synthetic and
 *    labelled as such in the interface; demo accounts have no credentials and cannot sign in.
 * Safe to run again: existing owner, budget and demo data are left unchanged.
 */
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/client";
import { assessmentCitations, assessments, documents, evidenceContributions, researchRequests, user } from "../src/db/schema";
import { POLICY } from "../src/lib/policy";
import { normalizeUrl, sha256, simhash } from "../src/lib/text";
import { getAuth, HANDLE_PATTERN } from "../src/server/auth";
import { ensureInitialPeriod, budgetStatus } from "../src/server/budget";
import { addComment, setOpinion } from "../src/server/community";
import { addAssertion, createChallenge, findOrCreateSpeaker, submitReview, verifyAssertion, voteChallenge } from "../src/server/governance";
import { publishResearch } from "../src/server/publication";
import { loadViewer, type Viewer } from "../src/server/viewer";

const db = getDb();

/**
 * Reads one line from the terminal in raw mode. Hidden input (passwords) is never echoed.
 * Supports backspace and Ctrl+C.
 */
function prompt(question: string, hidden = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    let buf = "";
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          cleanup();
          process.stdout.write("\n");
          resolve(buf.trim());
          return;
        }
        if (ch === "\u0003") {
          cleanup();
          process.stdout.write("\n");
          reject(new Error("cancelled"));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (buf.length) {
            buf = buf.slice(0, -1);
            if (!hidden) process.stdout.write("\b \b");
          }
          continue;
        }
        if (ch >= " ") {
          buf += ch;
          if (!hidden) process.stdout.write(ch);
        }
      }
    };
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function createOwner(): Promise<Viewer> {
  const [existing] = await db.select().from(user).where(eq(user.role, "owner"));
  if (existing) {
    console.log(`✓ Owner account already exists: @${existing.handle}`);
    return (await loadViewer(db, existing.id))!;
  }
  let email = process.env.SETUP_OWNER_EMAIL ?? "";
  let handle = process.env.SETUP_OWNER_HANDLE ?? "";
  let password = process.env.SETUP_OWNER_PASSWORD ?? "";
  if (!email || !handle || !password) {
    if (!process.stdin.isTTY) throw new Error("Run interactively (docker compose exec web npm run local:setup) or set SETUP_OWNER_EMAIL/HANDLE/PASSWORD.");
    console.log("\nCreate the owner account (the operator of this instance).");
    while (!/^\S+@\S+\.\S+$/.test(email)) email = await prompt("  E-mail (not public): ");
    while (!HANDLE_PATTERN.test(handle)) handle = await prompt("  Public pseudonym (3–30 letters, digits, _ . -): ");
    for (;;) {
      password = await prompt("  Password (min. 10 characters, not shown): ", true);
      if (password.length < 10) {
        console.log("  Too short.");
        continue;
      }
      if ((await prompt("  Repeat password: ", true)) === password) break;
      console.log("  Passwords differ, try again.");
    }
  }
  const res = await getAuth().api.signUpEmail({ body: { email, password, name: handle, handle, locale: "pl" } as never });
  const id = (res as { user?: { id: string } }).user?.id;
  const [row] = id ? await db.select().from(user).where(eq(user.id, id)) : await db.select().from(user).where(eq(user.email, email.toLowerCase()));
  if (!row) throw new Error("Owner account was not created (is the e-mail already registered?).");
  // The person running setup on the machine is trusted: the owner's address is verified here.
  await db.update(user).set({ role: "owner", emailVerified: true }).where(eq(user.id, row.id));
  await db.execute(sql`INSERT INTO role_events (user_id, handle_snapshot, role_from, role_to, explanation) VALUES (${row.id}, ${row.handle}, 'user', 'owner', 'Created by local setup')`);
  console.log(`✓ Owner @${row.handle} created. Sign in at the application address; enable two-step verification in Settings before reviewing or administering.`);
  return (await loadViewer(db, row.id))!;
}

// ------------------------------------------------------------------ demo data ----

const DEMO_TAG = "demo-v1";

async function demoUser(handle: string, opts: { role?: "user" | "reviewer"; ageDays?: number } = {}): Promise<Viewer> {
  const id = `demo_${handle}`;
  const created = new Date(Date.now() - (opts.ageDays ?? 40) * 86400_000);
  await db
    .insert(user)
    .values({ id, name: handle, email: `${handle}@demo.invalid`, emailVerified: true, createdAt: created, updatedAt: created, handle, role: opts.role ?? "user", twoFactorEnabled: opts.role === "reviewer", synthetic: true, bio: "Konto demonstracyjne (syntetyczne). / Synthetic demonstration account." })
    .onConflictDoNothing();
  return (await loadViewer(db, id))!;
}

async function demoClaim(owner: Viewer, wording: string, outcome: string, summary: string, reasoning: string, quote: string, stance: "supports" | "contradicts" | "context", topic: string) {
  const [r] = await db
    .insert(researchRequests)
    .values({
      ownerId: owner.id, idempotencyKey: `${DEMO_TAG}:${sha256(wording).slice(0, 16)}`, inputKind: "statement", inputText: wording, normalizedInput: wording.toLowerCase(),
      status: "completed", claimText: wording, interpretation: { topic, time_period: "2025" }, deadlineAt: new Date(), completedAt: new Date(), synthetic: true,
    })
    .onConflictDoNothing()
    .returning();
  if (!r) return null;
  const docText = `Biuletyn gminy Przykładowo (DOKUMENT SYNTETYCZNY, gmina fikcyjna). ${quote} Pozostała treść biuletynu dotyczy spraw organizacyjnych.`;
  const url = `https://example.org/demo/${sha256(wording).slice(0, 10)}`;
  const [doc] = await db
    .insert(documents)
    .values({ url, finalUrl: url, normalizedUrl: normalizeUrl(url)!, title: "Biuletyn gminy Przykładowo (syntetyczny)", siteName: "example.org (demo)", publishedAt: new Date("2025-06-01"), language: "pl", contentType: "text/html", contentHash: sha256(docText), simhash: simhash(docText), text: docText, fetchStatus: "ok", synthetic: true })
    .returning();
  const [a] = await db
    .insert(assessments)
    .values({ researchId: r.id, outcome, claimText: wording, summary, reasoning, limitations: ["Dane syntetyczne — tylko do demonstracji interfejsu."], asOf: new Date(), model: "demo", synthetic: true, validation: { independentSupporting: stance === "supports" ? 1 : 0, independentContradicting: stance === "contradicts" ? 1 : 0, dropped: [], rules: [] } })
    .returning();
  if (outcome !== "not_checkable") {
    const start = docText.indexOf(quote);
    await db.insert(assessmentCitations).values({ assessmentId: a!.id, documentId: doc!.id, quote, quoteStart: start, quoteEnd: start + quote.length, stance, independenceGroup: `g-${doc!.id.slice(0, 8)}` });
  }
  const { claim } = await publishResearch(owner, r.id, { topic });
  await db.execute(sql`UPDATE claims SET synthetic = true WHERE id = ${claim.id}`);
  return claim;
}

const review = (outcome: "supported" | "contradicted" | "misleading" | "insufficient", reasoning: string) => ({
  outcome,
  claimStatement: "Twierdzenie w brzmieniu z publikacji (demonstracja).",
  evidence: [{ url: "https://example.org/demo/zrodlo", quote: "Fragment syntetycznego źródła." }],
  contraryEvidence: [],
  reasoning,
});

async function loadDemo() {
  const [{ n }] = (await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM claims WHERE synthetic`)).rows as [{ n: number }];
  if (n > 0) {
    console.log("✓ Demonstration records already present; nothing added.");
    return;
  }
  const publisher = await demoUser("demo_redakcja");
  const reviewers = await Promise.all(["demo_recenzent_a", "demo_recenzent_b", "demo_recenzent_c"].map((h) => demoUser(h, { role: "reviewer" })));
  const people = await Promise.all(Array.from({ length: 14 }, (_, i) => demoUser(`demo_uczestnik_${i + 1}`, { ageDays: i < 12 ? 40 : 2 })));

  const A = await demoClaim(publisher, "W 2025 roku w gminie Przykładowo otwarto trzy nowe biblioteki publiczne.", "supported", "Syntetyczne źródło potwierdza otwarcie trzech bibliotek.", "Demonstracja: biuletyn gminy wymienia trzy otwarte biblioteki.", "W 2025 roku otwarto trzy nowe biblioteki publiczne.", "supports", "culture");
  const B = await demoClaim(publisher, "Gmina Przykładowo ma ponad milion mieszkańców.", "contradicted", "Syntetyczne źródło podaje liczbę 12 400 mieszkańców.", "Demonstracja: dane z biuletynu przeczą twierdzeniu.", "Gmina liczy 12 400 mieszkańców.", "contradicts", "society");
  const C = await demoClaim(publisher, "Bezrobocie w gminie Przykładowo spadło o połowę w ciągu roku.", "misleading", "Spadek dotyczył jednego kwartału, nie całego roku.", "Demonstracja: liczba jest prawdziwa tylko dla krótszego okresu.", "W drugim kwartale bezrobocie spadło o połowę w porównaniu z pierwszym kwartałem.", "context", "economy");
  const D = await demoClaim(publisher, "Most na rzece Przykładówce zbudowano w 1890 roku.", "insufficient", "Brak dokumentów pozwalających ustalić datę budowy.", "Demonstracja: brak źródeł nie oznacza, że twierdzenie jest fałszywe.", "Data budowy mostu nie jest znana.", "context", "history");
  const E = await demoClaim(publisher, "Gmina Przykładowo to najpiękniejsze miejsce w Polsce.", "not_checkable", "To ocena, a nie twierdzenie o faktach.", "Demonstracja: opinie nie podlegają sprawdzeniu faktów.", "", "context", "other");
  if (!A || !B || !C || !D || !E) return;

  // Explicit assertion by a fictional official (synthetic speaker), verified by a reviewer.
  const mayor = await findOrCreateSpeaker(db, "person", "Burmistrz gminy Przykładowo (postać fikcyjna)", publisher.id);
  await db.execute(sql`UPDATE speakers SET synthetic = true WHERE id = ${mayor.id}`);
  for (const c of [A, B, C]) {
    const r = await addAssertion(publisher, c.id, { speakerKind: "person", speakerName: mayor.name, polarity: "affirms", quote: "Tak powiedział burmistrz (cytat syntetyczny).", sourceUrl: "https://example.org/demo/wywiad" });
    await verifyAssertion(reviewers[0]!, r.assertion.id, "verified", "Przypisanie zgodne ze źródłem (demonstracja).");
  }

  // Opinions: distributions with uncertainty.
  const stances = ["supported", "supported", "supported", "unsure", "contradicted", "supported", "misleading", "supported", "insufficient", "supported", "supported", "unsure", "supported", "contradicted"] as const;
  for (let i = 0; i < people.length; i++) await setOpinion(people[i]!, A.id, stances[i]!);
  for (let i = 0; i < 5; i++) await setOpinion(people[i]!, C.id, i % 2 ? "misleading" : "supported");

  // Accepted evidence history makes 12 demo accounts eligible for challenge escalation.
  for (const [i, p] of people.slice(0, 12).entries()) {
    for (const [j, c] of [A, B, D, A, B].entries()) {
      const cv = (await db.execute<{ id: string }>(sql`SELECT id FROM claim_versions WHERE claim_id = ${c.id} ORDER BY version_no DESC LIMIT 1`)).rows[0]!;
      await db.insert(evidenceContributions).values({
        claimId: c.id, claimVersionId: cv.id, userId: p.id, url: `https://example.org/demo/dowod-${i}-${j}`, normalizedUrl: `example.org/demo/dowod-${i}-${j}`,
        quote: "Fragment syntetycznego dokumentu źródłowego.", stance: "context", explanation: "Dowód demonstracyjny (syntetyczny).", status: "accepted",
        decidedBy: reviewers[2]!.id, decidedAt: new Date(), decisionNote: "Demonstracja.", sourceCheck: "skipped",
      });
    }
  }

  // Official review states: A confirmed, B single review, C confirmed then disputed by the community.
  await submitReview(reviewers[0]!, A.id, review("supported", "Źródło gminy potwierdza otwarcie trzech bibliotek (demonstracja)."));
  await submitReview(reviewers[1]!, A.id, review("supported", "Zgadzam się — dane są jednoznaczne (demonstracja)."));
  await submitReview(reviewers[0]!, B.id, review("contradicted", "Liczba mieszkańców jest o rzędy wielkości mniejsza (demonstracja)."));
  await submitReview(reviewers[0]!, C.id, review("supported", "Spadek o połowę jest odnotowany (demonstracja)."));
  await submitReview(reviewers[1]!, C.id, review("supported", "Potwierdzam liczby z biuletynu (demonstracja)."));
  const challenge = await createChallenge(people[0]!, C.id, {
    explanation: "Spadek o połowę dotyczy tylko jednego kwartału, a nie całego roku — decyzja pomija ten kontekst (demonstracja).",
    evidence: [{ url: "https://example.org/demo/kwartaly", quote: "W drugim kwartale bezrobocie spadło o połowę." }],
  });
  // One eligible account opposes; nine more support (ten with the creator): the trial threshold escalates it.
  await voteChallenge(people[11]!, challenge.id, false);
  for (const p of people.slice(1, 10)) await voteChallenge(p, challenge.id, true);

  // A sourced discussion.
  const c1 = await addComment(people[2]!, A.id, "Czy ktoś ma listę adresów tych bibliotek? Źródło: https://example.org/demo/biblioteki", null);
  await addComment(publisher, A.id, "Adresy są w biuletynie gminy na stronie 4 (demonstracja).", c1.id);
  console.log("✓ Loaded demonstration records (all marked as synthetic): 5 checks, 18 demo accounts, opinions, evidence, reviews, a disputed decision with an open appeal.");
}

async function main() {
  const owner = await createOwner();
  await ensureInitialPeriod(db, `Approved by the user with PLAN.md v1 (US$${POLICY.budget.initialLimitUsd} first month; owner @${owner.handle})`);
  const b = await budgetStatus(db);
  console.log(`✓ Budget period: limit US$${b.limitUsd}, new paid research stops at US$${b.admissionCapUsd} (committed ${b.committedUsd.toFixed(4)}, reserved ${b.reservedUsd.toFixed(4)})`);
  let demo = process.env.SETUP_DEMO;
  if (!demo && process.stdin.isTTY) {
    demo = (await prompt("Load clearly labelled synthetic demonstration records? [Y/n] ")) || "y";
  }
  if (/^(y|yes|t|tak)$/i.test(demo ?? "n")) await loadDemo();
  console.log(`\nDone. Application: ${process.env.APP_URL ?? "http://localhost:3000"} · Mail (Mailpit): http://localhost:${process.env.MAILPIT_PORT ?? "8025"}`);
}

main()
  .catch((err) => {
    console.error("Setup failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
