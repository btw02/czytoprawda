/** Request schemas shared by the HTTP API, the OpenAPI document and future native clients. */
import { z } from "zod";
import { TOPICS } from "@/worker/provider/types";

const url = z.string().trim().max(2000);
const source = z.object({ url, quote: z.string().max(1500).optional(), note: z.string().max(1000).optional() });
const outcome = z.enum(["supported", "contradicted", "misleading", "insufficient", "not_checkable"]);

const assertion = z.object({
    speakerKind: z.enum(["self", "person", "publisher", "organisation"]),
    speakerName: z.string().trim().max(200).optional(),
    polarity: z.enum(["affirms", "denies"]),
    quote: z.string().trim().min(5).max(2000),
    sourceUrl: z.string().trim().max(2000),
    assertedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  });

export const S = {
  assertion,
  researchSubmit: z.object({
    kind: z.enum(["question", "statement", "url"]),
    text: z.string().trim().min(3).max(2000),
    url: url.optional(),
    refresh: z.boolean().optional(),
  }),
  clarification: z.object({ answer: z.string().trim().min(1).max(1000) }),
  publish: z.object({ topic: z.enum(TOPICS), assertion: assertion.nullable().optional() }),
  opinion: z.object({ stance: z.enum(["supported", "contradicted", "misleading", "insufficient", "unsure"]) }),
  comment: z.object({ body: z.string().trim().min(2).max(5000), parentId: z.string().uuid().nullable().optional() }),
  evidence: z.object({ url, quote: z.string().trim().min(12).max(1500), stance: z.enum(["supports", "contradicts", "context"]), explanation: z.string().trim().min(10).max(3000) }),
  decision: z.object({ decision: z.enum(["accepted", "rejected"]), note: z.string().trim().min(3).max(2000) }),
  bookmark: z.object({ on: z.boolean() }),
  challenge: z.object({ explanation: z.string().trim().min(30).max(5000), evidence: z.array(source).min(1).max(10) }),
  vote: z.object({ supports: z.boolean() }),
  note: z.object({ note: z.string().trim().min(20).max(5000) }),
  closeChallenge: z.object({ outcome: z.enum(["rejected", "resolved"]), note: z.string().trim().min(20).max(5000) }),
  review: z.object({
    outcome,
    claimStatement: z.string().trim().min(5).max(2000),
    evidence: z.array(source).max(20),
    contraryEvidence: z.array(source).max(20),
    reasoning: z.string().trim().min(20).max(10000),
  }),
  appealReview: z.object({
    verdict: z.enum(["uphold", "overturn"]),
    outcome,
    claimStatement: z.string().trim().min(5).max(2000),
    evidence: z.array(source).max(20),
    contraryEvidence: z.array(source).max(20),
    reasoning: z.string().trim().min(20).max(10000),
  }),
  assertionVerification: z.object({ verdict: z.enum(["verified", "rejected"]), note: z.string().trim().max(2000).default("") }),
  speakerCorrection: z.object({ note: z.string().trim().min(10).max(2000), sourceUrl: url }),
  version: z.object({
    wording: z.string().trim().min(5).max(2000),
    timePeriod: z.string().trim().max(200).nullable().optional(),
    contextNote: z.string().trim().max(2000).nullable().optional(),
    reason: z.string().trim().min(10).max(2000),
    material: z.boolean(),
  }),
  report: z.object({
    targetKind: z.enum(["claim", "comment", "evidence", "challenge", "user"]),
    targetId: z.string().min(1).max(100),
    reason: z.enum(["spam", "harassment", "personal_data", "illegal", "fabricated_source", "manipulation", "other"]),
    details: z.string().max(2000).optional(),
  }),
  handleReport: z.object({ action: z.enum(["dismiss", "hide"]), note: z.string().trim().min(3).max(2000) }),
  restore: z.object({ kind: z.enum(["claim", "comment", "evidence"]), id: z.string().uuid(), reason: z.string().trim().min(3).max(2000) }),
  block: z.object({ handle: z.string().trim().min(1).max(60), on: z.boolean() }),
  markRead: z.object({ ids: z.union([z.array(z.string().uuid()).max(200), z.literal("all")]) }),
  account: z.object({ bio: z.string().max(500).nullable().optional(), locale: z.enum(["pl", "en"]).optional() }),
  flagReview: z.object({ finding: z.enum(["confirmed", "not_confirmed"]), note: z.string().trim().min(10).max(2000) }),
  invite: z.object({ handle: z.string().trim().min(1).max(60), explanation: z.string().trim().min(10).max(2000) }),
  respond: z.object({ accept: z.boolean() }),
  role: z.object({ handle: z.string().trim().min(1).max(60), role: z.enum(["user", "reviewer", "admin"]), explanation: z.string().trim().min(10).max(2000), misconductFlagId: z.string().uuid().nullable().optional() }),
  suspension: z.object({ handle: z.string().trim().min(1).max(60), days: z.number().int().min(0).max(365), reason: z.string().trim().min(10).max(2000), flagId: z.string().uuid().nullable().optional() }),
  budgetPeriod: z.object({
    limitUsd: z.number().positive().max(10000),
    admissionCapUsd: z.number().positive().max(10000),
    days: z.number().int().min(1).max(366),
    confirmation: z.string(),
  }),
  locale: z.object({ locale: z.enum(["pl", "en"]) }),
};
