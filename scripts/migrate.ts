/**
 * Applies SQL migrations from ./drizzle, then installs/updates the pg-boss job schema and queues.
 * Run once per start by the `migrate` compose service, before web and worker start.
 */
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, getDb } from "../src/db/client";
import { createBoss, ensureQueues } from "../src/server/jobs";

const started = Date.now();
await migrate(getDb(), { migrationsFolder: new URL("../drizzle", import.meta.url).pathname });
const boss = createBoss("migrator");
await boss.start();
await ensureQueues(boss);
await boss.stop({ graceful: false });
console.log(`[migrate] database schema and job queues are up to date (${Date.now() - started} ms)`);
await closeDb();
