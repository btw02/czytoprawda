/** Runtime configuration. Only values that genuinely differ between installations live here. */
export type ResearchProviderName = "openai" | "fixture";

export const env = {
  get appUrl(): string {
    return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  },
  /** Extra browser origin for the optional HTTPS phone-testing proxy, for example https://192.168.1.20:3443. */
  get phoneOrigin(): string | null {
    const v = process.env.PHONE_ORIGIN?.trim();
    return v ? v.replace(/\/+$/, "") : null;
  },
  get authSecret(): string {
    const secret = process.env.BETTER_AUTH_SECRET ?? "";
    if (secret.length < 32) {
      throw new Error("BETTER_AUTH_SECRET must be set to a random value of at least 32 characters (see .env.example).");
    }
    return secret;
  },
  get smtp() {
    return {
      host: process.env.SMTP_HOST ?? "localhost",
      port: Number(process.env.SMTP_PORT ?? 1025),
      from: process.env.MAIL_FROM ?? "czytoprawda <no-reply@czytoprawda.local>",
    };
  },
  get openaiApiKey(): string | null {
    const v = process.env.OPENAI_API_KEY?.trim();
    return v ? v : null;
  },
  get openaiModel(): string {
    return process.env.OPENAI_MODEL?.trim() || "gpt-6.1-sol";
  },
  /**
   * "fixture" is a deterministic, clearly labelled synthetic provider for automated tests.
   * It is refused unless ALLOW_FIXTURE_PROVIDER=1, so it can never be enabled by accident.
   */
  get researchProvider(): ResearchProviderName {
    const v = process.env.RESEARCH_PROVIDER?.trim();
    if (v === "fixture") {
      if (process.env.ALLOW_FIXTURE_PROVIDER !== "1") {
        throw new Error("RESEARCH_PROVIDER=fixture is for automated tests and requires ALLOW_FIXTURE_PROVIDER=1.");
      }
      return "fixture";
    }
    return "openai";
  },
  get isProduction(): boolean {
    return process.env.NODE_ENV === "production";
  },
};
