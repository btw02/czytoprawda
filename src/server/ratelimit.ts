/**
 * Per-account limits on actions that create shared content or paid work. They act
 * automatically; repeatedly hitting them only opens a manipulation flag for human review.
 */
import { and, eq, gte, sql } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { manipulationFlags, rateEvents } from "@/db/schema";
import { AppError } from "./errors";

export const LIMITS = {
  research_submit: { max: 20, windowMinutes: 24 * 60 },
  comment: { max: 30, windowMinutes: 60 },
  evidence: { max: 20, windowMinutes: 60 },
  challenge_create: { max: 5, windowMinutes: 24 * 60 },
  challenge_vote: { max: 60, windowMinutes: 60 },
  opinion: { max: 120, windowMinutes: 60 },
  report: { max: 30, windowMinutes: 24 * 60 },
  assertion: { max: 30, windowMinutes: 24 * 60 },
} as const;

export type LimitedAction = keyof typeof LIMITS;

export async function enforceRate(db: DbOrTx, userId: string, action: LimitedAction): Promise<void> {
  const { max, windowMinutes } = LIMITS[action];
  const since = new Date(Date.now() - windowMinutes * 60_000);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(rateEvents)
    .where(and(eq(rateEvents.userId, userId), eq(rateEvents.action, action), gte(rateEvents.createdAt, since)));
  if ((row?.n ?? 0) >= max) {
    await db.insert(rateEvents).values({ userId, action: `limit_hit:${action}` });
    const [hits] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(rateEvents)
      .where(and(eq(rateEvents.userId, userId), sql`${rateEvents.action} LIKE 'limit_hit:%'`, gte(rateEvents.createdAt, new Date(Date.now() - 3600_000))));
    if ((hits?.n ?? 0) >= 5) {
      const day = new Date().toISOString().slice(0, 10);
      await db
        .insert(manipulationFlags)
        .values({ kind: "limit_evasion", subjectUserId: userId, details: { action, hitsLastHour: hits?.n }, dedupeKey: `limit:${userId}:${day}` })
        .onConflictDoNothing();
    }
    throw new AppError("rate_limited", 429, { action, retryAfterMinutes: windowMinutes });
  }
  await db.insert(rateEvents).values({ userId, action });
}
