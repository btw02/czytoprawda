/**
 * The /api/v1 routing table. Each entry declares method, path, access level, request schema and
 * handler; the same table produces the OpenAPI document, so documentation cannot drift.
 * Permission checks live in the business functions; access levels here are for documentation
 * and early rejection only.
 */
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { user } from "@/db/schema";
import { DEFAULT_LOCALE, isLocale } from "@/i18n";
import { budgetStatus, createBudgetPeriod } from "../budget";
import { claimIdBySlug, changeWording, getClaimPage, getSource, listBookmarks, listFeed, searchPublic } from "../claims";
import { addComment, addEvidence, decideEvidence, deleteOwnComment, setOpinion, withdrawOpinion } from "../community";
import { invalid, notFound } from "../errors";
import {
  addAssertion,
  closeChallenge,
  createChallenge,
  openAppeal,
  recordSpeakerCorrection,
  submitAppealReview,
  submitReview,
  verifyAssertion,
  voteChallenge,
} from "../governance";
import { fileReport, handleReport, restoreContent, reviewFlag, setBlock, suspendUser } from "../moderation";
import { listNotifications, markRead, setBookmark, unreadCount } from "../notifications";
import { accountProfile, speakerPage } from "../profiles";
import { publicationPreview, publishResearch, requestRefresh } from "../publication";
import { reviewQueue } from "../queue";
import { answerClarification, cancelResearch, getResearch, listResearch, retryResearch, submitResearch, workerOnline } from "../research/service";
import { changeRole, inviteReviewer, respondToInvitation, revokeInvitation } from "../roles";
import { updateProfile } from "../accounts";
import { requireAdmin, requireReviewer, requireUser, type Viewer } from "../viewer";
import { toPublicClaim, toPublicResearch } from "./public-shapes";
import { S } from "./schemas";

export type Access = "public" | "user" | "reviewer" | "admin" | "owner";

export type Ctx = {
  req: Request;
  viewer: Viewer | null;
  params: Record<string, string>;
  body: unknown;
  query: URLSearchParams;
};

export type RouteDef = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  access: Access;
  summary: string;
  tag: string;
  body?: z.ZodType;
  /** Responses that do not depend on the viewer may be cached publicly for a short time. */
  publicCache?: boolean;
  idempotencyKey?: boolean;
  handler: (ctx: Ctx) => Promise<unknown>;
};

const db = () => getDb();
const idemKey = (req: Request) => {
  const key = req.headers.get("idempotency-key")?.trim();
  if (!key || !/^[\w-]{8,100}$/.test(key)) throw invalid("idempotency_key_required");
  return key;
};
const claimId = (slug: string) => claimIdBySlug(db(), slug);

export const ROUTES: RouteDef[] = [
  { method: "GET", path: "/health", access: "public", tag: "system", summary: "Service health: database and worker liveness",
    handler: async () => {
      await db().execute(sql`SELECT 1`);
      return { ok: true, database: "ok", worker: (await workerOnline()) ? "online" : "offline" };
    } },
  { method: "GET", path: "/search", access: "public", tag: "public", summary: "Search published checks and their sources (?q=)", publicCache: true,
    handler: async ({ query }) => searchPublic(db(), query.get("q") ?? "") },
  { method: "GET", path: "/feed", access: "public", tag: "public", summary: "Chronological public feed (?before=<id>)", publicCache: true,
    handler: async ({ query }) => ({ items: await listFeed(db(), { before: Number(query.get("before")) || undefined }) }) },
  { method: "GET", path: "/claims/{slug}", access: "public", tag: "public", summary: "Public check: evidence assessment, community opinion and official review, kept separate", publicCache: true,
    handler: async ({ params }) => {
      const page = await getClaimPage(params.slug!, null);
      if (!page) throw notFound("claim_not_found");
      return toPublicClaim(page);
    } },
  { method: "GET", path: "/claims/{slug}/me", access: "user", tag: "community", summary: "The signed-in account's state for a check (opinion, bookmark, votes)",
    handler: async ({ params, viewer }) => (await getClaimPage(params.slug!, requireUser(viewer)))?.viewerState ?? null },
  { method: "GET", path: "/sources/{id}", access: "public", tag: "public", summary: "Public source document and the checks citing it", publicCache: true,
    handler: async ({ params }) => (await getSource(db(), params.id!)) ?? Promise.reject(notFound()) },
  { method: "GET", path: "/profiles/{handle}", access: "public", tag: "public", summary: "Public profile with grade and evidence history", publicCache: true,
    handler: async ({ params }) => {
      const p = await accountProfile(db(), params.handle!);
      if (!p) throw notFound();
      return { ...p, user: { handle: p.user.handle, role: p.user.role, bio: p.user.bio, createdAt: p.user.createdAt, synthetic: p.user.synthetic } };
    } },
  { method: "GET", path: "/speakers/{slug}", access: "public", tag: "public", summary: "Speaker or publisher with grade, sample, period, topics and decisions", publicCache: true,
    handler: async ({ params }) => (await speakerPage(db(), params.slug!)) ?? Promise.reject(notFound()) },

  // ---------------------------------------------------------------- research
  { method: "GET", path: "/research", access: "user", tag: "research", summary: "Your private research history",
    handler: async ({ viewer }) => ({ items: await listResearch(requireUser(viewer)) }) },
  { method: "POST", path: "/research", access: "user", tag: "research", summary: "Start private research; returns its id immediately. Requires an Idempotency-Key header.", body: S.researchSubmit, idempotencyKey: true,
    handler: async ({ viewer, body, req }) => {
      const b = body as z.infer<typeof S.researchSubmit>;
      const r = await submitResearch(requireUser(viewer), { ...b, idempotencyKey: idemKey(req) });
      return { id: r.research.id, status: r.research.status, reused: r.reused };
    } },
  { method: "GET", path: "/research/{id}", access: "user", tag: "research", summary: "Status, progress and results of your research",
    handler: async ({ viewer, params }) => toPublicResearch(await getResearch(requireUser(viewer), params.id!)) },
  { method: "POST", path: "/research/{id}/clarification", access: "user", tag: "research", summary: "Answer a clarification question", body: S.clarification,
    handler: async ({ viewer, params, body }) => answerClarification(requireUser(viewer), params.id!, (body as { answer: string }).answer) },
  { method: "POST", path: "/research/{id}/retry", access: "user", tag: "research", summary: "Retry failed or interrupted research (may repeat billed work)",
    handler: async ({ viewer, params }) => retryResearch(requireUser(viewer), params.id!) },
  { method: "POST", path: "/research/{id}/cancel", access: "user", tag: "research", summary: "Cancel waiting research",
    handler: async ({ viewer, params }) => cancelResearch(requireUser(viewer), params.id!) },
  { method: "GET", path: "/research/{id}/preview", access: "user", tag: "research", summary: "Exactly what publication would make public",
    handler: async ({ viewer, params }) => publicationPreview(requireUser(viewer), params.id!) },
  { method: "POST", path: "/research/{id}/publish", access: "user", tag: "research", summary: "Publish and ask the community (idempotent)", body: S.publish,
    handler: async ({ viewer, params, body }) => {
      const r = await publishResearch(viewer, params.id!, body as z.infer<typeof S.publish>);
      return { slug: r.claim.slug, created: r.created };
    } },

  // --------------------------------------------------------------- community
  { method: "POST", path: "/claims/{slug}/opinion", access: "user", tag: "community", summary: "Set your opinion (one per account per claim version)", body: S.opinion,
    handler: async ({ viewer, params, body }) => setOpinion(viewer, await claimId(params.slug!), (body as { stance: "unsure" }).stance) },
  { method: "DELETE", path: "/claims/{slug}/opinion", access: "user", tag: "community", summary: "Withdraw your opinion",
    handler: async ({ viewer, params }) => withdrawOpinion(viewer, await claimId(params.slug!)) },
  { method: "POST", path: "/claims/{slug}/bookmark", access: "user", tag: "community", summary: "Save or unsave a check", body: S.bookmark,
    handler: async ({ viewer, params, body }) => setBookmark(db(), requireUser(viewer).id, await claimId(params.slug!), (body as { on: boolean }).on) },
  { method: "POST", path: "/claims/{slug}/comments", access: "user", tag: "community", summary: "Add a comment (URLs in the text are recorded as sources)", body: S.comment,
    handler: async ({ viewer, params, body }) => {
      const b = body as z.infer<typeof S.comment>;
      return { id: (await addComment(viewer, await claimId(params.slug!), b.body, b.parentId ?? null)).id };
    } },
  { method: "DELETE", path: "/comments/{id}", access: "user", tag: "community", summary: "Delete your own comment",
    handler: async ({ viewer, params }) => deleteOwnComment(viewer, params.id!) },
  { method: "POST", path: "/claims/{slug}/evidence", access: "user", tag: "community", summary: "Contribute sourced evidence", body: S.evidence,
    handler: async ({ viewer, params, body }) => ({ id: (await addEvidence(viewer, await claimId(params.slug!), body as z.infer<typeof S.evidence>)).id }) },
  { method: "POST", path: "/claims/{slug}/assertions", access: "user", tag: "community", summary: "Record an explicit assertion of the claim (yours or attributed)", body: S.assertion,
    handler: async ({ viewer, params, body }) => {
      const r = await addAssertion(viewer, await claimId(params.slug!), body as z.infer<typeof S.assertion>);
      return { id: r.assertion.id, status: r.assertion.status, repeated: r.repeated };
    } },
  { method: "POST", path: "/claims/{slug}/challenges", access: "user", tag: "accountability", summary: "Submit a sourced challenge", body: S.challenge,
    handler: async ({ viewer, params, body }) => ({ id: (await createChallenge(viewer, await claimId(params.slug!), body as z.infer<typeof S.challenge>)).id }) },
  { method: "POST", path: "/challenges/{id}/votes", access: "user", tag: "accountability", summary: "Support or oppose a challenge", body: S.vote,
    handler: async ({ viewer, params, body }) => voteChallenge(viewer, params.id!, (body as { supports: boolean }).supports) },
  { method: "POST", path: "/claims/{slug}/refresh", access: "user", tag: "research", summary: "Re-investigate a public check (publisher or reviewer; paid). Requires Idempotency-Key.", idempotencyKey: true,
    handler: async ({ viewer, params, req }) => {
      const r = await requestRefresh(viewer, await claimId(params.slug!), idemKey(req));
      return { id: r.research.id, reused: r.reused };
    } },

  // ------------------------------------------------------------ official review
  { method: "POST", path: "/claims/{slug}/reviews", access: "reviewer", tag: "review", summary: "Structured official review (two agreeing reviewers confirm a decision)", body: S.review,
    handler: async ({ viewer, params, body }) => submitReview(viewer, await claimId(params.slug!), body as z.infer<typeof S.review>) },
  { method: "POST", path: "/claims/{slug}/versions", access: "reviewer", tag: "review", summary: "Change wording (material change creates a new version)", body: S.version,
    handler: async ({ viewer, params, body }) => changeWording(viewer, await claimId(params.slug!), body as z.infer<typeof S.version>) },
  { method: "POST", path: "/appeals/{id}/reviews", access: "reviewer", tag: "review", summary: "Independent appeal review (uphold or overturn)", body: S.appealReview,
    handler: async ({ viewer, params, body }) => submitAppealReview(viewer, params.id!, body as z.infer<typeof S.appealReview>) },
  { method: "POST", path: "/challenges/{id}/appeal", access: "reviewer", tag: "review", summary: "Open independent review of a challenge", body: S.note,
    handler: async ({ viewer, params, body }) => openAppeal(viewer, params.id!, (body as { note: string }).note) },
  { method: "POST", path: "/challenges/{id}/close", access: "reviewer", tag: "review", summary: "Reject or resolve a challenge with a public explanation", body: S.closeChallenge,
    handler: async ({ viewer, params, body }) => {
      const b = body as z.infer<typeof S.closeChallenge>;
      return closeChallenge(viewer, params.id!, b.outcome, b.note);
    } },
  { method: "POST", path: "/evidence/{id}/decision", access: "reviewer", tag: "review", summary: "Accept or reject an evidence contribution", body: S.decision,
    handler: async ({ viewer, params, body }) => {
      const b = body as z.infer<typeof S.decision>;
      return decideEvidence(viewer, params.id!, b.decision, b.note);
    } },
  { method: "POST", path: "/assertions/{id}/verification", access: "reviewer", tag: "review", summary: "Verify or reject an attribution", body: S.assertionVerification,
    handler: async ({ viewer, params, body }) => {
      const b = body as z.infer<typeof S.assertionVerification>;
      return verifyAssertion(viewer, params.id!, b.verdict, b.note);
    } },
  { method: "POST", path: "/assertions/{id}/correction", access: "reviewer", tag: "review", summary: "Record that the speaker corrected the statement", body: S.speakerCorrection,
    handler: async ({ viewer, params, body }) => {
      const b = body as z.infer<typeof S.speakerCorrection>;
      return recordSpeakerCorrection(viewer, params.id!, b.note, b.sourceUrl);
    } },
  { method: "GET", path: "/review/queue", access: "reviewer", tag: "review", summary: "Everything waiting for review, with conflicts",
    handler: async ({ viewer }) => reviewQueue(db(), requireReviewer(viewer).id) },
  { method: "POST", path: "/flags/{id}/reviews", access: "reviewer", tag: "review", summary: "Finding on a manipulation flag (two must agree)", body: S.flagReview,
    handler: async ({ viewer, params, body }) => {
      const b = body as z.infer<typeof S.flagReview>;
      return reviewFlag(viewer, params.id!, b.finding, b.note);
    } },

  // -------------------------------------------------------------- moderation
  { method: "POST", path: "/reports", access: "user", tag: "moderation", summary: "Report content or an account", body: S.report,
    handler: async ({ viewer, body }) => ({ id: (await fileReport(viewer, body as z.infer<typeof S.report>)).id }) },
  { method: "POST", path: "/reports/{id}/handle", access: "reviewer", tag: "moderation", summary: "Dismiss a report or hide the content", body: S.handleReport,
    handler: async ({ viewer, params, body }) => {
      const b = body as z.infer<typeof S.handleReport>;
      return handleReport(viewer, params.id!, b.action, b.note);
    } },
  { method: "POST", path: "/moderation/restore", access: "reviewer", tag: "moderation", summary: "Restore hidden content", body: S.restore,
    handler: async ({ viewer, body }) => {
      const b = body as z.infer<typeof S.restore>;
      return restoreContent(viewer, b.kind, b.id, b.reason);
    } },
  { method: "POST", path: "/blocks", access: "user", tag: "moderation", summary: "Block or unblock an account", body: S.block,
    handler: async ({ viewer, body }) => {
      const b = body as z.infer<typeof S.block>;
      return setBlock(viewer, b.handle, b.on);
    } },

  // ---------------------------------------------------------------- account
  { method: "GET", path: "/notifications", access: "user", tag: "account", summary: "Your notifications",
    handler: async ({ viewer }) => {
      const v = requireUser(viewer);
      return { unread: await unreadCount(db(), v.id), items: await listNotifications(db(), v.id) };
    } },
  { method: "POST", path: "/notifications/read", access: "user", tag: "account", summary: "Mark notifications read", body: S.markRead,
    handler: async ({ viewer, body }) => markRead(db(), requireUser(viewer).id, (body as { ids: string[] | "all" }).ids) },
  { method: "GET", path: "/bookmarks", access: "user", tag: "account", summary: "Your saved checks",
    handler: async ({ viewer }) => ({ items: await listBookmarks(db(), requireUser(viewer).id) }) },
  { method: "PATCH", path: "/account", access: "user", tag: "account", summary: "Update bio or language", body: S.account,
    handler: async ({ viewer, body }) => updateProfile(db(), requireUser(viewer), body as z.infer<typeof S.account>) },
  { method: "POST", path: "/invitations/{id}/respond", access: "user", tag: "account", summary: "Accept or decline a reviewer invitation", body: S.respond,
    handler: async ({ viewer, params, body }) => respondToInvitation(viewer, params.id!, (body as { accept: boolean }).accept) },
  { method: "POST", path: "/locale", access: "public", tag: "account", summary: "Choose interface language (cookie; also saved to the account)", body: S.locale,
    handler: async ({ viewer, body }) => {
      const locale = (body as { locale: "pl" | "en" }).locale;
      if (viewer) await updateProfile(db(), viewer, { locale });
      return { locale, setCookie: `locale=${locale}; Path=/; Max-Age=31536000; SameSite=Lax` };
    } },

  // ------------------------------------------------------------------ admin
  { method: "POST", path: "/admin/invitations", access: "admin", tag: "admin", summary: "Invite an account to become a reviewer", body: S.invite,
    handler: async ({ viewer, body }) => {
      const b = body as z.infer<typeof S.invite>;
      return { id: (await inviteReviewer(viewer, b.handle, b.explanation)).id };
    } },
  { method: "DELETE", path: "/admin/invitations/{id}", access: "admin", tag: "admin", summary: "Revoke a pending invitation",
    handler: async ({ viewer, params }) => revokeInvitation(viewer, params.id!) },
  { method: "POST", path: "/admin/roles", access: "admin", tag: "admin", summary: "Change a role with a recorded explanation", body: S.role,
    handler: async ({ viewer, body }) => {
      const b = body as z.infer<typeof S.role>;
      return changeRole(viewer, b.handle, b.role, b.explanation, b.misconductFlagId ?? null);
    } },
  { method: "POST", path: "/admin/suspensions", access: "admin", tag: "admin", summary: "Suspend an account (over 7 days needs a confirmed finding)", body: S.suspension,
    handler: async ({ viewer, body }) => {
      const b = body as z.infer<typeof S.suspension>;
      const [u] = await db().select({ id: user.id }).from(user).where(sql`lower(${user.handle}) = lower(${b.handle})`);
      if (!u) throw notFound("user_not_found");
      return suspendUser(viewer, u.id, b.days, b.reason, b.flagId ?? undefined);
    } },
  { method: "GET", path: "/admin/budget", access: "admin", tag: "admin", summary: "Spending: committed, reserved and available",
    handler: async ({ viewer }) => {
      requireAdmin(viewer);
      return budgetStatus(db());
    } },
  { method: "POST", path: "/admin/budget-periods", access: "owner", tag: "admin", summary: "Approve a new budget period (owner only, explicit confirmation)", body: S.budgetPeriod,
    handler: async ({ viewer, body }) => createBudgetPeriod(viewer, body as z.infer<typeof S.budgetPeriod>, db()) },
];

/** Converts "/claims/{slug}" into a matcher. */
export function matchRoute(method: string, path: string): { route: RouteDef; params: Record<string, string> } | null {
  for (const route of ROUTES) {
    if (route.method !== method) continue;
    const names: string[] = [];
    const re = new RegExp(`^${route.path.replace(/\{(\w+)\}/g, (_, n: string) => (names.push(n), "([^/]+)"))}$`);
    const m = re.exec(path);
    if (m) return { route, params: Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1]!)])) };
  }
  return null;
}

export function localeFor(viewer: Viewer | null, req: Request) {
  if (viewer) return viewer.locale;
  const cookie = /(?:^|;\s*)locale=(pl|en)/.exec(req.headers.get("cookie") ?? "")?.[1];
  return isLocale(cookie) ? cookie : DEFAULT_LOCALE;
}

