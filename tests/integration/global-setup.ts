/** Recreates the test database schema and applies all migrations once per run. */
import { execFileSync } from "node:child_process";
import pg from "pg";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://test:test@127.0.0.1:55432/test";
  if (!/127\.0\.0\.1|localhost/.test(url) || !/\/test(\?|$)/.test(url)) {
    throw new Error(`Refusing to reset a non-test database: ${url.replace(/:[^:@/]+@/, ":***@")}`);
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query("DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS pgboss CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;");
  await client.end();
  execFileSync("npx", ["tsx", "scripts/migrate.ts"], { stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
}
