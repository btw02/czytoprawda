import { expect, request as playwrightRequest, test, type Browser, type Page } from "@playwright/test";
import { BASE, OWNER, PASSWORD, db, enableTwoFactor, linkFromMail, login, makeEligible, registerViaApi, registerViaUi, uniqueHandle } from "./helpers";

/**
 * The complete agreed workflow, through the real interface wherever a person would act:
 * registration with e-mail verification → private research → publication → opinions, comments,
 * evidence and bookmarks → two-reviewer confirmation → sourced challenge escalated by eligible
 * accounts → independent appeal that reverses the decision → notifications → password recovery
 * → account deletion.
 */
test.describe.serial("registration to appeal", () => {
  let publisher: { email: string; handle: string };
  let researchId = "";
  let slug = "";
  let community: { page: Page; email: string; handle: string };
  const reviewers: { page: Page; handle: string; email: string }[] = [];
  let owner: Page;

  async function newPage(browser: Browser) {
    const ctx = await browser.newContext({ baseURL: BASE, locale: "pl-PL" });
    return ctx.newPage();
  }

  test("publisher registers, researches privately and publishes", async ({ page }) => {
    publisher = await registerViaUi(page, uniqueHandle("autor"));
    await page.goto("/ask");
    await page.getByLabel("Twierdzenie", { exact: true }).check();
    await page.getByLabel("Treść").fill("Mikołaj Kopernik urodził się w Toruniu w 1473 roku");
    await page.getByRole("button", { name: "Rozpocznij badanie" }).click();
    await page.waitForURL(/\/research\/[0-9a-f-]{36}/);
    researchId = page.url().split("/research/")[1]!.split("?")[0]!;
    await expect(page.getByText("Twoje zapytanie (prywatne)")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Wynik" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("WYNIK SYNTETYCZNY").first()).toBeVisible();
    await expect(page.getByText("Potwierdzone").first()).toBeVisible();
    // Validation removed the provider's invented quotation and counted the syndicated copy once.
    await page.getByText("Jak sprawdziliśmy tę ocenę").click();
    await expect(page.getByText("Usunięto cytat nieobecny w źródle")).toBeVisible();
    await page.getByLabel("Temat").selectOption("history");
    await page.getByRole("button", { name: "Opublikuj i zapytaj społeczność" }).click();
    await page.waitForURL(/\/claims\//);
    slug = page.url().split("/claims/")[1]!;
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Kopernik");
    await expect(page.getByText("PRYWATNE")).toHaveCount(0);
  });

  test("private research stays private", async ({ browser }) => {
    const other = await newPage(browser);
    await registerViaApi(other.context().request, uniqueHandle("ciekawski"));
    const res = await other.goto(`/research/${researchId}`);
    expect(res?.status()).toBe(404);
    await expect(other.getByRole("heading", { name: "Nie znaleziono" })).toBeVisible();
    await expect(other.getByText("Twoje zapytanie (prywatne)")).toHaveCount(0);
    expect(await other.content()).not.toContain("Mikołaj Kopernik urodził się w Toruniu w 1473 roku");
    const api = await other.context().request.get(`/api/v1/research/${researchId}`);
    expect(api.status()).toBe(404);
    const anon = await (await playwrightRequest.newContext({ baseURL: BASE })).get(`/api/v1/research/${researchId}`);
    expect(anon.status()).toBe(401);
    const publicClaim = await (await playwrightRequest.newContext({ baseURL: BASE })).get(`/api/v1/claims/${slug}`);
    expect(await publicClaim.text()).not.toContain(researchId);
  });

  test("community gives opinions, sourced comments, evidence and bookmarks", async ({ browser }) => {
    const page = await newPage(browser);
    const acct = await registerViaUi(page, uniqueHandle("czytelnik"));
    community = { page, ...acct };
    await page.goto(`/claims/${slug}`);
    await page.getByRole("radio", { name: "Prawdziwe", exact: true }).check();
    await expect(page.getByText("1 uczestnik").first()).toBeVisible();
    await page.getByRole("radio", { name: "Nie wiem", exact: true }).check();
    await page.waitForTimeout(500);
    await page.reload();
    await expect(page.getByText("1 uczestnik").first()).toBeVisible(); // a change does not add a participant
    await page.getByLabel("Dodaj komentarz").fill("Akt chrztu potwierdza datę: https://example.org/akt-chrztu");
    await page.getByRole("button", { name: "Wyślij", exact: true }).click();
    await expect(page.getByText("Akt chrztu potwierdza datę")).toBeVisible();
    await page.getByText("Dodaj dowód ze źródłem").click();
    await page.getByLabel("Adres źródła").fill("fixture://czytoprawda.test/e2e/zrodlo");
    await page.getByLabel("Dosłowny fragment ze źródła").fill("Kopernik urodził się 19 lutego 1473 roku w Toruniu.");
    await page.getByLabel("Wyjaśnienie", { exact: true }).fill("Biografia potwierdza miejsce urodzenia.");
    await page.getByRole("button", { name: "Dodaj dowód" }).click();
    await expect(page.getByText("Dziękujemy. Dowód czeka na weryfikację")).toBeVisible();
    // Contributing evidence saves the check automatically, so the contributor hears about changes.
    await expect(page.getByRole("button", { name: "Zapisane" })).toBeVisible();
    await page.getByRole("button", { name: "Zapisane" }).click();
    await expect(page.getByRole("button", { name: "Zapisz", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Zapisz", exact: true }).click();
    await expect(page.getByRole("button", { name: "Zapisane" })).toBeVisible();
  });

  test("owner enables two-step verification and invites reviewers who accept", async ({ browser }) => {
    owner = await newPage(browser);
    await login(owner, OWNER.email, OWNER.password);
    await enableTwoFactor(owner, OWNER.password);
    for (let i = 0; i < 3; i++) {
      const page = await newPage(browser);
      const acct = await registerViaUi(page, uniqueHandle(`recenzent${i}`));
      reviewers.push({ page, ...acct });
      await owner.goto("/admin");
      await owner.locator("#inv-handle").fill(acct.handle);
      await owner.locator("#inv-expl").fill("Zaproszenie testowe: doświadczenie w weryfikacji źródeł.");
      await owner.getByRole("button", { name: "Zaproś" }).click();
      await expect(owner.getByText("Zapisano.").first()).toBeVisible();
      await page.goto("/notifications");
      await page.getByRole("button", { name: "Przyjmuję" }).click();
      await page.waitForTimeout(500);
      // Reviewers cannot act until two-step verification is on.
      await page.goto("/review");
      await expect(page.getByText("wymaga włączonej weryfikacji dwuetapowej").first()).toBeVisible();
      await enableTwoFactor(page);
    }
    await owner.goto("/reviewers");
    for (const r of reviewers) await expect(owner.getByRole("link", { name: `@${r.handle}` })).toBeVisible();
  });

  async function review(page: Page, outcome: string, reasoning: string) {
    await page.goto(`/claims/${slug}`);
    const form = page.locator("details", { hasText: "Dodaj recenzję" }).first();
    await form.locator("summary").click();
    await form.getByLabel("Wynik", { exact: true }).selectOption(outcome);
    await form.getByLabel("Dowody", { exact: true }).fill("https://example.org/biografia | Urodził się w Toruniu");
    await form.getByLabel("Uzasadnienie").fill(reasoning);
    await form.getByRole("button", { name: "Zapisz recenzję" }).click();
    // After saving, the form closes and the review appears in the public list.
    await expect(page.getByText(reasoning).first()).toBeVisible();
  }

  test("two unconflicted reviewers confirm the decision", async () => {
    await review(reviewers[0]!.page, "supported", "Źródła biograficzne zgodnie potwierdzają datę i miejsce.");
    await reviewers[0]!.page.reload();
    await expect(reviewers[0]!.page.getByText("Jedna recenzja (niepotwierdzona)").first()).toBeVisible();
    await review(reviewers[1]!.page, "supported", "Potwierdzam na podstawie niezależnego źródła.");
    await reviewers[1]!.page.reload();
    await expect(reviewers[1]!.page.getByText("Potwierdzona przez dwóch recenzentów").first()).toBeVisible();
  });

  test("a sourced challenge supported by eligible accounts escalates once to independent review", async () => {
    const page = community.page;
    const [{ id: communityId }] = (await db().query<{ id: string }>("SELECT id FROM \"user\" WHERE email = $1", [community.email])).rows as [{ id: string }];
    await makeEligible(communityId);
    await page.goto(`/claims/${slug}`);
    await page.getByText("Zakwestionuj decyzję").click();
    await page.getByLabel("Wyjaśnienie (min. 30 znaków)").fill("Recenzenci pominęli spór historyków o kalendarz juliański i dokładną datę urodzenia.");
    await page.locator("textarea[name=evidence]").fill("https://example.org/kalendarz | Data według kalendarza juliańskiego");
    await page.getByRole("button", { name: "Wyślij zakwestionowanie" }).click();
    await expect(page.getByText("Zakwestionowanie dodane.")).toBeVisible();
    const [{ id: challengeId }] = (await db().query<{ id: string }>("SELECT ch.id FROM challenges ch JOIN claims c ON c.id = ch.claim_id WHERE c.slug = $1", [slug])).rows as [{ id: string }];

    const results: boolean[] = [];
    for (let i = 0; i < 9; i++) {
      const ctx = await playwrightRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: BASE } });
      const voter = await registerViaApi(ctx, uniqueHandle(`glos${i}`));
      await makeEligible(voter.id);
      const res = await ctx.post(`/api/v1/challenges/${challengeId}/votes`, { data: { supports: true } });
      expect(res.ok(), await res.text()).toBeTruthy();
      results.push(((await res.json()) as { escalated: boolean }).escalated);
    }
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results.at(-1)).toBe(true);
    await page.reload();
    await expect(page.getByText("Sporna — trwa niezależna recenzja").first()).toBeVisible();
    await expect(page.getByText("Skierowane przez społeczność")).toBeVisible();
    await expect(page.getByText("Dopóki odwołanie trwa")).toBeVisible();
  });

  async function appealReview(page: Page, reasoning: string) {
    await page.goto(`/claims/${slug}`);
    const form = page.locator("details", { hasText: "Dodaj recenzję odwoławczą" }).first();
    await form.locator("summary").click();
    await form.getByLabel("Zmienić decyzję").check();
    await form.getByLabel("Nowy wynik").selectOption("misleading");
    await form.getByLabel("Dowody", { exact: true }).fill("https://example.org/kalendarz | Data według kalendarza juliańskiego");
    await form.getByLabel("Uzasadnienie").fill(reasoning);
    await form.getByRole("button", { name: "Zapisz recenzję odwoławczą" }).click();
  }

  test("original reviewers cannot resolve the appeal; two independent reviewers reverse it", async () => {
    await appealReview(reviewers[0]!.page, "Próba rozstrzygnięcia przez pierwotnego recenzenta.");
    await expect(reviewers[0]!.page.getByText("Konflikt interesów").first()).toBeVisible();

    await appealReview(reviewers[2]!.page, "Twierdzenie pomija różnicę kalendarzy; potrzebny kontekst.");
    await expect(reviewers[2]!.page.getByText("Twierdzenie pomija różnicę kalendarzy").first()).toBeVisible();
    await appealReview(owner, "Zgadzam się: data bez kontekstu kalendarza wprowadza w błąd.");
    await expect(owner.getByText("Zgadzam się: data bez kontekstu").first()).toBeVisible();
    await owner.reload();
    await expect(owner.getByText("Odwołanie uwzględnione — decyzja odwrócona").first()).toBeVisible();
    await expect(owner.getByText("Brak kontekstu / wprowadza w błąd").first()).toBeVisible();
    await expect(owner.getByText("Odwrócenie decyzji").first()).toBeVisible();

    const page = community.page;
    await page.goto("/notifications");
    await expect(page.getByText("Rozstrzygnięto Twoje zakwestionowanie")).toBeVisible();
    await expect(page.getByText("Decyzja w zapisanym sprawdzeniu jest sporna")).toBeVisible();
  });

  test("password recovery by e-mail", async ({ browser }) => {
    const page = await newPage(browser);
    await page.goto("/forgot-password");
    await page.getByLabel("Adres e-mail").fill(publisher.email);
    await page.getByRole("button", { name: "Wyślij link" }).click();
    await expect(page.getByText("Jeśli konto istnieje")).toBeVisible();
    await page.goto(await linkFromMail(publisher.email, "Zmiana hasła"));
    await page.waitForURL(/\/reset-password\?token=/);
    await page.getByLabel("Nowe hasło").fill("nowe-haslo-po-resecie-1");
    await page.getByLabel("Powtórz hasło").fill("nowe-haslo-po-resecie-1");
    await page.getByRole("button", { name: "Ustaw hasło" }).click();
    await expect(page.getByText("Hasło zmienione.")).toBeVisible();
    await login(page, publisher.email, "nowe-haslo-po-resecie-1");
    await expect(page.getByRole("link", { name: `@${publisher.handle}` })).toBeVisible();
  });

  test("account deletion removes private data and anonymises comments", async ({ browser }) => {
    const page = await newPage(browser);
    const acct = await registerViaUi(page, uniqueHandle("odchodzacy"));
    await page.goto(`/claims/${slug}`);
    await page.getByLabel("Dodaj komentarz").fill("Komentarz, który zniknie razem z kontem.");
    await page.getByRole("button", { name: "Wyślij", exact: true }).click();
    await expect(page.getByText("Komentarz, który zniknie")).toBeVisible();
    await page.goto("/settings#delete");
    await page.locator("#del-pass").fill(PASSWORD);
    await page.locator("#del-confirm").fill("USUŃ");
    await page.getByRole("button", { name: "Usuń konto na zawsze" }).click();
    await page.waitForURL(`${BASE}/`);
    const rows = await db().query("SELECT 1 FROM \"user\" WHERE email = $1", [acct.email]);
    expect(rows.rowCount).toBe(0);
    await page.goto(`/claims/${slug}`);
    await expect(page.getByText("Komentarz, który zniknie")).toHaveCount(0);
    await expect(page.getByText("[Komentarz usunięty]").first()).toBeVisible();
  });
});
