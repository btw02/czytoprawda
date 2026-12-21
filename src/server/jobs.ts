/**
 * Durable jobs in PostgreSQL (pg-boss). The pg-boss schema and queues are created by the
 * migration step, so the web process only needs a lightweight sender.
 */
import { sql } from "drizzle-orm";
import { fromDrizzle, PgBoss } from "pg-boss";
import { databaseUrl, type Tx } from "@/db/client";

export const QUEUES = {
  research: "research",
  evidenceCheck: "evidence-check",
  maintenance: "maintenance",
} as const;

export const QUEUE_OPTIONS = {
  // Handlers record business failures themselves; pg-boss retries only after crashes or
  // unexpected exceptions, and the pipeline reconciles uncertain paid calls before resuming.
  [QUEUES.research]: { retryLimit: 3, retryDelay: 10, retryBackoff: true, expireInSeconds: 15 * 60, heartbeatSeconds: 30 },
  [QUEUES.evidenceCheck]: { retryLimit: 2, retryDelay: 30, expireInSeconds: 5 * 60 },
  [QUEUES.maintenance]: { retryLimit: 0, expireInSeconds: 5 * 60 },
} as const;

export function createBoss(role: "worker" | "sender" | "migrator"): PgBoss {
  const boss = new PgBoss({
    connectionString: databaseUrl(),
    schema: "pgboss",
    max: role === "worker" ? 5 : 2,
    ...(role === "worker" ? {} : { supervise: false, schedule: false }),
    migrate: role !== "sender",
  });
  boss.on("error", (err: Error) => console.error(`[jobs:${role}]`, err.message));
  return boss;
}

export async function ensureQueues(boss: PgBoss): Promise<void> {
  for (const [name, options] of Object.entries(QUEUE_OPTIONS)) {
    const existing = await boss.getQueue(name);
    if (existing) await boss.updateQueue(name, options);
    else await boss.createQueue(name, options);
  }
}

const holder = globalThis as { __czytoprawdaBoss?: Promise<PgBoss> };

async function sender(): Promise<PgBoss> {
  holder.__czytoprawdaBoss ??= (async () => {
    const boss = createBoss("sender");
    await boss.start();
    return boss;
  })().catch((err) => {
    holder.__czytoprawdaBoss = undefined;
    throw err;
  });
  return holder.__czytoprawdaBoss;
}

/**
 * Enqueues a job inside the caller's transaction: the job exists if and only if the
 * transaction commits. A fixed job id makes enqueueing idempotent.
 */
export async function enqueueInTx(tx: Tx, queue: string, data: object, id?: string): Promise<void> {
  const boss = await sender();
  await boss.send(queue, data, { db: fromDrizzle(tx, sql), ...(id ? { id } : {}) });
}
