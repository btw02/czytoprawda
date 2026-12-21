import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" } },
      {
        resolve: { alias },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          globalSetup: ["tests/integration/global-setup.ts"],
          fileParallelism: false,
          testTimeout: 60_000,
          hookTimeout: 120_000,
          env: {
            DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://test:test@127.0.0.1:55432/test",
            BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0123456789",
            RESEARCH_PROVIDER: "fixture",
            ALLOW_FIXTURE_PROVIDER: "1",
            SMTP_PORT: "1",
          },
        },
      },
    ],
  },
});
