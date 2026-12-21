import { createHmac, randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import pg from "pg";

export const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
export const MAILPIT = process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:58025";
export const OWNER = { email: process.env.E2E_OWNER_EMAIL ?? "owner@example.test", password: process.env.E2E_OWNER_PASSWORD ?? "e2e-owner-password-1" };
export const PASSWORD = "e2e-user-password-1";

let pool: pg.Pool | undefined;
export function db(): pg.Pool {
  pool ??= new pg.Pool({ connectionString: process.env.E2E_DATABASE_URL, max: 2 });
  return pool;
}

/** Better Auth limits sign-ups per address; the tests create many accounts from one address. */
export async function clearAuthRateLimits() {
  await db().query("DELETE FROM rate_limit");
}

export function uniqueHandle(prefix: string) {
  return `${prefix}_${randomUUID().slice(0, 6)}`;
}

async function mailFor(email: string, subjectPart: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const list = (await res.json()) as { messages: { ID: string; Subject: string }[] };
    const msg = list.messages.find((m) => m.Subject.includes(subjectPart));
    if (msg) {
      const full = (await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as { Text: string };
      return full.Text;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No "${subjectPart}" e-mail for ${email}`);
}

export async function linkFromMail(email: string, subjectPart: string): Promise<string> {
  const text = await mailFor(email, subjectPart);
  const url = /https?:\/\/\S+/.exec(text)?.[0];
  if (!url) throw new Error("No link in e-mail");
  return url.replace(/^https?:\/\/[^/]+/, BASE);
}

/** Registers and verifies through the real interface and e-mail. */
export async function registerViaUi(page: Page, handle: string): Promise<{ email: string; handle: string }> {
  await clearAuthRateLimits();
  const email = `${handle}@example.test`;
  await page.goto("/register");
  await page.getByLabel("Pseudonim publiczny").fill(handle);
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Powtórz hasło").fill(PASSWORD);
  await page.getByRole("button", { name: "Załóż konto" }).click();
  await expect(page.getByText(`Wysłaliśmy link weryfikacyjny na adres ${email}`)).toBeVisible();
  await page.goto(await linkFromMail(email, "Potwierdź adres"));
  await expect(page.getByText("Adres e-mail potwierdzony")).toBeVisible();
  return { email, handle };
}

/** Registers, verifies and signs in through the HTTP API (for accounts that only vote). */
export async function registerViaApi(request: APIRequestContext, handle: string) {
  await clearAuthRateLimits();
  const email = `${handle}@example.test`;
  const res = await request.post("/api/auth/sign-up/email", { data: { email, password: PASSWORD, name: handle, handle, callbackURL: "/welcome" }, headers: { origin: BASE } });
  expect(res.ok(), await res.text()).toBeTruthy();
  const verify = await request.get(await linkFromMail(email, "Potwierdź adres"));
  expect(verify.ok()).toBeTruthy();
  const [row] = (await db().query<{ id: string }>("SELECT id FROM \"user\" WHERE email = $1", [email])).rows;
  return { email, handle, id: row!.id };
}

export async function login(page: Page, email: string, password = PASSWORD, totpSecret?: string) {
  await clearAuthRateLimits();
  await page.goto("/login");
  await page.getByLabel("Adres e-mail").fill(email);
  await page.getByLabel("Hasło").fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  if (totpSecret) {
    await page.waitForURL(/\/two-factor/);
    await page.getByLabel("Kod z aplikacji").fill(totp(totpSecret));
    await page.getByRole("button", { name: "Potwierdź" }).click();
  }
  await page.waitForURL((u) => !/\/(login|two-factor)/.test(u.pathname));
}

export async function logout(page: Page) {
  await page.getByRole("button", { name: "Wyloguj" }).click();
  await page.waitForURL(`${BASE}/`);
}

/** RFC 6238 TOTP (SHA-1, 30 s, 6 digits), as used by authenticator apps. */
export function totp(secretBase32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secretBase32.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, "0");
}

/** Enables two-step verification in Settings and returns the secret. */
export async function enableTwoFactor(page: Page, password = PASSWORD): Promise<string> {
  await page.goto("/settings#security");
  await page.locator("#tf-pass").fill(password);
  await page.getByRole("button", { name: "Włącz" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("Kod z aplikacji").fill(totp(secret));
  await page.getByRole("button", { name: "Potwierdź kod" }).click();
  await expect(page.getByText("Kody zapasowe")).toBeVisible();
  await page.getByRole("button", { name: "Zapisałem kody" }).click();
  return secret;
}

/** Test-only shortcut: the 7-day account age and accepted-evidence history cannot happen in minutes. */
export async function makeEligible(userId: string) {
  const claims = (await db().query<{ id: string; cv: string }>(
    "SELECT c.id, (SELECT id FROM claim_versions v WHERE v.claim_id = c.id ORDER BY version_no DESC LIMIT 1) AS cv FROM claims c ORDER BY c.created_at LIMIT 3",
  )).rows;
  await db().query("UPDATE \"user\" SET created_at = now() - interval '8 days' WHERE id = $1", [userId]);
  for (let i = 0; i < 5; i++) {
    const c = claims[i % 3]!;
    await db().query(
      `INSERT INTO evidence_contributions (claim_id, claim_version_id, user_id, url, normalized_url, quote, stance, explanation, status, source_check)
       VALUES ($1, $2, $3, $4, $5, 'Fragment testowy wystarczająco długi.', 'context', 'Wyjaśnienie testowe.', 'accepted', 'skipped')`,
      [c.id, c.cv, userId, `https://example.org/e2e/${userId}/${i}`, `example.org/e2e/${userId}/${i}`],
    );
  }
}
