import { execFileSync } from "node:child_process";
import pg from "pg";

/** Empties the local test database and runs local:setup with the owner and demonstration data. */
export default async function globalSetup() {
  const url = process.env.E2E_DATABASE_URL;
  if (!url || process.env.E2E_ALLOW_RESET !== "1") throw new Error("Set E2E_DATABASE_URL and E2E_ALLOW_RESET=1 (the database will be emptied).");
  const parsed = new URL(url);
  const dbName = parsed.pathname.slice(1);
  const confirmed = process.env.E2E_CONFIRM_DATABASE === dbName || /(smoke|e2e|test)/.test(dbName);
  if (!["127.0.0.1", "localhost"].includes(parsed.hostname) || !confirmed) {
    throw new Error("Refusing to reset a database that is not a local test database.");
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const tables = await client.query<{ t: string }>(
    "SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'status_transitions'",
  );
  await client.query(`TRUNCATE ${tables.rows.map((r) => r.t).join(", ")} RESTART IDENTITY CASCADE`);
  await client.query("DELETE FROM pgboss.job");
  await client.end();
  execFileSync("node", ["node_modules/tsx/dist/cli.mjs", "scripts/local-setup.ts"], {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: url,
      SETUP_OWNER_EMAIL: process.env.E2E_OWNER_EMAIL ?? "owner@example.test",
      SETUP_OWNER_HANDLE: "wlasciciel",
      SETUP_OWNER_PASSWORD: process.env.E2E_OWNER_PASSWORD ?? "e2e-owner-password-1",
      SETUP_DEMO: "yes",
    },
  });
}
