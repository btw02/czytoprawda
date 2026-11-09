/**
 * Free (unpaid) check of a community evidence contribution: is the source reachable and does
 * the quoted passage appear in it? Failures only open a flag for human investigation.
 */
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { evidenceContributions, manipulationFlags } from "@/db/schema";
import { findQuote } from "@/lib/text";
import { fetchAndStore, type PipelineDeps } from "./pipeline";

export async function checkEvidence(db: Db, evidenceId: string, deps: Pick<PipelineDeps, "provider" | "fetchDocument">): Promise<void> {
  const [ev] = await db.select().from(evidenceContributions).where(eq(evidenceContributions.id, evidenceId));
  if (!ev || ev.sourceCheck !== "pending") return;
  if (ev.url.startsWith("fixture:")) {
    await db.update(evidenceContributions).set({ sourceCheck: "skipped" }).where(eq(evidenceContributions.id, ev.id));
    return;
  }
  const doc = await fetchAndStore(db, deps, ev.url);
  const result = doc.fetchStatus !== "ok" || !doc.text ? "inaccessible" : findQuote(doc.text, ev.quote) ? "quote_found" : "quote_not_found";
  await db.update(evidenceContributions).set({ sourceCheck: result, documentId: doc.id }).where(eq(evidenceContributions.id, ev.id));
  if (result !== "quote_found") {
    await db
      .insert(manipulationFlags)
      .values({
        kind: "fabricated_source",
        claimId: ev.claimId,
        subjectUserId: ev.userId,
        details: { evidenceId: ev.id, url: ev.url, check: result, note: "automatic check; inaccessible pages and changed articles are common innocent causes" },
        dedupeKey: `fabricated:${ev.id}`,
      })
      .onConflictDoNothing();
  }
}
