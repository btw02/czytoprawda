/**
 * Better Auth configuration: verified e-mail accounts with public pseudonyms (handles),
 * password recovery, TOTP two-factor (required for reviewers and administrators) and
 * account deletion with documented anonymisation of public contributions.
 */
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { env } from "@/lib/env";
import { anonymizeBeforeDeletion } from "./accounts";
import { sendAccountMail } from "./mail";

export const HANDLE_PATTERN = /^[\p{L}\p{N}_.-]{3,30}$/u;

function createAuth() {
  const db = getDb();
  const trustedOrigins = [env.appUrl, ...(env.phoneOrigin ? [env.phoneOrigin] : [])];
  return betterAuth({
    appName: "czytoprawda",
    baseURL: env.appUrl,
    secret: env.authSecret,
    trustedOrigins,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        twoFactor: schema.twoFactor,
        rateLimit: schema.rateLimit,
      },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      autoSignIn: false,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({ user, url }) => {
        await sendAccountMail("reset", user.email, url, (user as { locale?: string }).locale);
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({ user, url }) => {
        await sendAccountMail("verify", user.email, url, (user as { locale?: string }).locale);
      },
    },
    user: {
      additionalFields: {
        handle: { type: "string", required: true, input: true },
        locale: { type: "string", required: false, input: true, defaultValue: "pl" },
        role: { type: "string", required: false, input: false, defaultValue: "user" },
        bio: { type: "string", required: false, input: false },
        synthetic: { type: "boolean", required: false, input: false, defaultValue: false },
        suspendedUntil: { type: "date", required: false, input: false },
      },
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          await anonymizeBeforeDeletion(getDb(), user.id);
        },
      },
    },
    session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60 * 60, max: 10 },
        "/request-password-reset": { window: 60 * 60, max: 5 },
        "/send-verification-email": { window: 60 * 60, max: 5 },
        "/two-factor/verify-totp": { window: 60, max: 10 },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const handle = String(user.handle ?? "").trim();
            if (!HANDLE_PATTERN.test(handle)) {
              throw new APIError("BAD_REQUEST", { message: "invalid_handle", code: "INVALID_HANDLE" });
            }
            const taken = await db.execute(sql`SELECT 1 FROM "user" WHERE lower(handle) = lower(${handle}) LIMIT 1`);
            if (taken.rows.length > 0) {
              throw new APIError("BAD_REQUEST", { message: "handle_taken", code: "HANDLE_TAKEN" });
            }
            const locale = user.locale === "en" ? "en" : "pl";
            // The display name is always the public pseudonym; no real name is collected.
            return { data: { ...user, handle, name: handle, locale, role: "user" } };
          },
        },
      },
    },
    advanced: { useSecureCookies: env.appUrl.startsWith("https://") },
    plugins: [twoFactor({ issuer: "czytoprawda" }), nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
const holder = globalThis as { __czytoprawdaAuth?: Auth };

export function getAuth(): Auth {
  holder.__czytoprawdaAuth ??= createAuth();
  return holder.__czytoprawdaAuth;
}
