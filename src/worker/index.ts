/**
 * Research worker: runs queued research, evidence source checks and maintenance.
 * Start with `npm run worker` (the `worker` compose service).
 */
import { hostname } from "node:os";
import type { Job } from "pg-boss";
import { closeDb, getDb } from "@/db/client";
import { createBoss, ensureQueues, QUEUES } from "@/server/jobs";
import { checkEvidence } from "./evidence-check";
import { heartbeat, sweepDeadlines } from "./maintenance";
import { runResearch } from "./pipeline";
import { createProvider } from "./provider";
import { ProviderError } from "./provider/types";
import { env } from "@/lib/env";

const workerId = `${hostname()}:${process.pid}`;
const db = getDb();
const boss = createBoss("worker");

async function main() {
  // Fail fast on configuration errors other than a missing API key, which is reported per request.
  void env.researchProvider;
  await boss.start();
  await ensureQueues(boss);
  await boss.schedule(QUEUES.maintenance, "* * * * *");
  await heartbeat(db, workerId);

  await boss.work<{ researchId: string }>(QUEUES.research, { localConcurrency: 2 }, async (jobs: Job<{ researchId: string }>[]) => {
    for (const job of jobs) {
      let provider;
      try {
        provider = createProvider();
      } catch (err) {
        if (!(err instanceof ProviderError)) throw err;
        const { finishWithoutProvider } = await import("./no-provider");
        await finishWithoutProvider(db, job.data.researchId, err.code);
        continue;
      }
      await runResearch(job.data.researchId, { db, provider, signal: job.signal });
    }
  });

  await boss.work<{ evidenceId: string }>(QUEUES.evidenceCheck, { localConcurrency: 2 }, async (jobs: Job<{ evidenceId: string }>[]) => {
    for (const job of jobs) {
      let provider;
      try {
        provider = createProvider();
      } catch {
        const { FixtureProvider } = await import("./provider/fixture");
        provider = new FixtureProvider(); // only used for fixture:// URLs; real URLs are fetched normally
      }
      await checkEvidence(db, job.data.evidenceId, { provider });
    }
  });

  await boss.work(QUEUES.maintenance, async () => {
    await heartbeat(db, workerId);
    await sweepDeadlines(db);
  });

  const beat = setInterval(() => void heartbeat(db, workerId).catch((e: Error) => console.error("[worker] heartbeat:", e.message)), 30_000);
  console.log(`[worker] ${workerId} ready (provider: ${env.researchProvider}${env.researchProvider === "openai" ? `, model ${env.openaiModel}, key ${env.openaiApiKey ? "present" : "missing"}` : ", SYNTHETIC"})`);

  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal}: stopping`);
    clearInterval(beat);
    await boss.stop({ graceful: true, timeout: 20_000 }).catch(() => undefined);
    await closeDb();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch(async (err) => {
  console.error("[worker] failed to start:", err instanceof Error ? err.message : err);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
