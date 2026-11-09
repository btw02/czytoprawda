import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { researchRequests } from "@/db/schema";
import { notify } from "@/server/notifications";
import { addEvent } from "@/server/research/service";

/** The provider is not configured: queued research fails with a clear, retryable error. */
export async function finishWithoutProvider(db: Db, researchId: string, code: string): Promise<void> {
  const updated = await db
    .update(researchRequests)
    .set({ status: "failed", errorCode: code, updatedAt: new Date() })
    .where(and(eq(researchRequests.id, researchId), inArray(researchRequests.status, ["queued", "interpreting"])))
    .returning({ ownerId: researchRequests.ownerId, pass: researchRequests.pass });
  if (!updated[0]) return;
  await addEvent(db, researchId, "failed", "research.event.failed", { code });
  await notify(db, updated[0].ownerId, "research_failed", `research:${researchId}:failed:${updated[0].pass}`, { researchId, code });
}
