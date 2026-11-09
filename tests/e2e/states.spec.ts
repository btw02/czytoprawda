import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { BASE, db, registerViaApi, uniqueHandle } from "./helpers";

async function demoSlug(status: string) {
  const r = await db().query<{ slug: string }>("SELECT c.slug FROM claims c JOIN decisions d ON d.claim_id = c.id WHERE c.synthetic AND d.status = $1 LIMIT 1", [status]);
  return r.rows[0]!.slug;
}

test.describe("accessibility", () => {
  for (const path of ["/", "/feed", "/search?q=gmina", "/login", "/register", "/methodology", "/privacy", "/speakers"]) {
    test(`no serious accessibility violations on ${path}`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
    });
  }

  test("no serious accessibility violations on a disputed claim page", async ({ page }) => {
    await page.goto(`/claims/${await demoSlug("disputed")}`);
    await page.waitForLoadState("networkidle");
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });

  test("keyboard: skip link first, then search", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Przejdź do treści" })).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(page.locator("#header-q")).toBeFocused();
    await page.keyboard.type("biblioteki");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/search\?q=biblioteki/);
    await expect(page.getByRole("link", { name: /biblioteki publiczne/ })).toBeVisible();
  });
});

test.describe("states", () => {
  test("disputed, single-review and insufficient-history states are labelled", async ({ page }) => {
    await page.goto(`/claims/${await demoSlug("disputed")}`);
    await expect(page.getByText("Sporna — trwa niezależna recenzja").first()).toBeVisible();
    await expect(page.getByText("DANE SYNTETYCZNE").first()).toBeVisible();
    await page.goto(`/claims/${await demoSlug("single_review")}`);
    await expect(page.getByText("Jedna recenzja (niepotwierdzona)").first()).toBeVisible();
    await page.goto("/speakers");
    await page.getByRole("link", { name: /Burmistrz/ }).click();
    await expect(page.getByText("Za krótka historia")).toBeVisible();
  });

  test("empty states for a new account", async ({ page }) => {
    await registerViaApi(page.context().request, uniqueHandle("pusty"));
    await page.goto("/bookmarks");
    await expect(page.getByText("Nie masz zapisanych sprawdzeń.")).toBeVisible();
    await page.goto("/research");
    await expect(page.getByText("Nie masz jeszcze badań.")).toBeVisible();
    await page.goto("/notifications");
    await expect(page.getByText("Brak powiadomień.")).toBeVisible();
  });

  test("provider failure is a recoverable error; clarification is asked and used", async ({ page }) => {
    await registerViaApi(page.context().request, uniqueHandle("pytajacy"));
    await page.goto("/ask");
    await page.getByLabel("Twierdzenie", { exact: true }).check();
    await page.getByLabel("Treść").fill("awaria-dostawcy Rzeka Wisła ma 1047 km długości");
    await page.getByRole("button", { name: "Rozpocznij badanie" }).click();
    await page.waitForURL(/\/research\//);
    await expect(page.getByText("Dostawca AI zwrócił błąd")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: "Spróbuj ponownie" })).toBeVisible();
    await page.goto("/feed");
    await expect(page.getByRole("heading", { name: "Aktualności" })).toBeVisible();

    await page.goto("/ask");
    await page.getByLabel("Treść").fill("Czy wczoraj prezydent podpisał ustawę o mediach?");
    await page.getByRole("button", { name: "Rozpocznij badanie" }).click();
    await page.waitForURL(/\/research\//);
    await expect(page.getByRole("heading", { name: "Doprecyzuj, o co chodzi" })).toBeVisible({ timeout: 60_000 });
    await page.getByLabel("8 listopada 2026").check();
    await page.getByRole("button", { name: "Kontynuuj badanie" }).click();
    await expect(page.getByRole("heading", { name: "Wynik" })).toBeVisible({ timeout: 60_000 });
  });

  test("long Polish text stays readable on a phone-sized screen", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, locale: "pl-PL" });
    const page = await ctx.newPage();
    await registerViaApi(ctx.request, uniqueHandle("dlugi"));
    const long = "Według zapowiedzi Ministerstwa Zdrowia źdźbło żółtej trawy, gęślą jaźń i chrząszcz brzmią w trzcinie w Szczebrzeszynie, a Główny Urząd Statystyczny opublikował w 2025 roku raport o długości przeciętnego życia mieszkańców województwa świętokrzyskiego, wskazując wydłużenie o dwa lata w porównaniu z dekadą wcześniejszą oraz wyraźne różnice między miastami a obszarami wiejskimi";
    await page.goto("/ask");
    await page.getByLabel("Twierdzenie", { exact: true }).check();
    await page.getByLabel("Treść").fill(long);
    await page.getByRole("button", { name: "Rozpocznij badanie" }).click();
    await page.waitForURL(/\/research\//);
    await expect(page.getByRole("heading", { name: "Wynik" })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Opublikuj i zapytaj społeczność" }).click();
    await page.waitForURL(/\/claims\//);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Szczebrzeszynie");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("original-language excerpts are shown with a labelled translation", async ({ page }) => {
    await registerViaApi(page.context().request, uniqueHandle("tlumacz"));
    await page.goto("/ask");
    await page.getByLabel("Twierdzenie", { exact: true }).check();
    await page.getByLabel("Treść").fill("angielski Kopernik studiował na Akademii Krakowskiej");
    await page.getByRole("button", { name: "Rozpocznij badanie" }).click();
    await page.waitForURL(/\/research\//);
    await expect(page.getByRole("heading", { name: "Wynik" })).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('blockquote[lang="en"]').first()).toContainText("According to the source data");
    await expect(page.getByText("Tłumaczenie (maszynowe):").first()).toBeVisible();
  });

  test("budget exhaustion pauses new paid research visibly", async ({ page }) => {
    await registerViaApi(page.context().request, uniqueHandle("budzet"));
    await db().query("UPDATE budget_periods SET committed_usd = admission_cap_usd");
    try {
      await page.goto("/ask");
      await expect(page.getByText("Osiągnięto próg wydatków").first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Rozpocznij badanie" })).toBeDisabled();
      const res = await page.context().request.post("/api/v1/research", { data: { kind: "statement", text: "Test budżetu" }, headers: { "idempotency-key": `budget-${Date.now()}`, origin: BASE } });
      expect(res.status()).toBe(503);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("budget_exhausted");
    } finally {
      await db().query("UPDATE budget_periods SET committed_usd = 0");
    }
  });

  test("English interface", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "English" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("See what the evidence says");
    await page.getByRole("button", { name: "Polski" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sprawdź, co mówią dowody");
  });
});

test.describe("installable app and offline", () => {
  test("manifest and service worker are served; offline is explicit", async ({ page, context }) => {
    const manifest = await (await page.request.get("/manifest.webmanifest")).json();
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    await page.goto("/");
    const registered = await page.evaluate(async () => {
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 10_000))]);
      return Boolean(reg);
    });
    expect(registered).toBe(true);
    await context.setOffline(true);
    await expect(page.getByText("Jesteś offline.")).toBeVisible();
    await page.reload().catch(() => undefined);
    await expect(page.getByRole("heading", { name: "Jesteś offline" })).toBeVisible();
    await context.setOffline(false);
  });

  test("private pages are not cacheable or indexable", async ({ request }) => {
    for (const path of ["/research", "/settings", "/notifications"]) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.headers()["cache-control"]).toContain("no-store");
      expect(res.headers()["x-robots-tag"]).toContain("noindex");
    }
  });
});
