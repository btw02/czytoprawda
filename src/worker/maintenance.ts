import { and, inArray, lt, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { researchRequests, workerHeartbeats } from "@/db/schema";
import { expireIfOverdue } from "@/server/research/service";

export async function heartbeat(db: Db, workerId: string): Promise<void> {
  await db
    .insert(workerHeartbeats)
    .values({ id: workerId })
    .onConflictDoUpdate({ target: workerHeartbeats.id, set: { seenAt: sql`now()` } });
  await db.delete(workerHeartbeats).where(lt(workerHeartbeats.seenAt, new Date(Date.now() - 24 * 3600_000)));
}

/** Fails research whose deadline passed, so nothing waits forever. */
export async function sweepDeadlines(db: Db): Promise<number> {
  const overdue = await db
    .select({ id: researchRequests.id })
    .from(researchRequests)
    .where(
      and(
        inArray(researchRequests.status, ["queued", "interpreting", "researching", "retrieving", "assessing", "validating", "needs_clarification"]),
        lt(researchRequests.deadlineAt, new Date()),
      ),
    )
    .limit(200);
  for (const r of overdue) await expireIfOverdue(db, r.id);
  return overdue.length;
}
