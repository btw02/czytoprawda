/**
 * Database schema. Better Auth tables (user, session, account, verification,
 * two_factor, rate_limit) follow the field list Better Auth 1.7 generates for
 * this configuration; application tables follow PLAN.md section 4.
 *
 * Status columns are text with CHECK constraints so that invalid states are
 * rejected by PostgreSQL itself. Search columns, extensions and triggers are
 * added by the hand-written SQL migration in drizzle/ (see 0001_search.sql).
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const created = () => ts("created_at").notNull().defaultNow();
const inList = (column: string, values: readonly string[]) =>
  sql.raw(`${column} IN (${values.map((v) => `'${v}'`).join(", ")})`);

export const ROLES = ["user", "reviewer", "admin", "owner"] as const;
export const OUTCOMES = ["supported", "contradicted", "misleading", "insufficient", "not_checkable"] as const;
export const OPINION_STANCES = ["supported", "contradicted", "misleading", "insufficient", "unsure"] as const;
export const EVIDENCE_STANCES = ["supports", "contradicts", "context"] as const;

// ---------------------------------------------------------------- auth ----

export const user = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    twoFactorEnabled: boolean("two_factor_enabled").default(false),
    handle: text("handle").notNull(),
    role: text("role").notNull().default("user"),
    locale: text("locale").notNull().default("pl"),
    bio: text("bio"),
    synthetic: boolean("synthetic").notNull().default(false),
    suspendedUntil: ts("suspended_until"),
  },
  (t) => [
    uniqueIndex("user_handle_lower_uq").on(sql`lower(${t.handle})`),
    check("user_role_ck", inList("role", ROLES)),
    check("user_locale_ck", inList("locale", ["pl", "en"])),
    uniqueIndex("user_single_owner_uq").on(t.role).where(sql`role = 'owner'`),
  ],
);

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const twoFactor = pgTable(
  "two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: ts("locked_until"),
  },
  (t) => [index("two_factor_user_idx").on(t.userId), index("two_factor_secret_idx").on(t.secret)],
);

export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// ---------------------------------------------------- roles and identity ----

export const roleEvents = pgTable("role_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  handleSnapshot: text("handle_snapshot").notNull(),
  roleFrom: text("role_from").notNull(),
  roleTo: text("role_to").notNull(),
  explanation: text("explanation").notNull(),
  actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: created(),
});

export const reviewerInvitations = pgTable(
  "reviewer_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inviteeId: text("invitee_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    invitedBy: text("invited_by").references(() => user.id, { onDelete: "set null" }),
    explanation: text("explanation").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: created(),
    respondedAt: ts("responded_at"),
  },
  (t) => [
    check("reviewer_invitations_status_ck", inList("status", ["pending", "accepted", "declined", "revoked"])),
    uniqueIndex("reviewer_invitations_pending_uq").on(t.inviteeId).where(sql`status = 'pending'`),
  ],
);

/** Optional stronger identity tier. No provider is integrated in v1; rows can only come from a real integration. */
export const identityVerifications = pgTable(
  "identity_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    status: text("status").notNull(),
    subjectRef: text("subject_ref"),
    verifiedAt: ts("verified_at"),
    createdAt: created(),
  },
  (t) => [
    check("identity_verifications_status_ck", inList("status", ["pending", "approved", "rejected", "revoked"])),
    uniqueIndex("identity_verifications_subject_uq").on(t.provider, t.subjectRef),
  ],
);

// --------------------------------------------------------- research ----

export const RESEARCH_STATUSES = [
  "queued",
  "interpreting",
  "needs_clarification",
  "researching",
  "retrieving",
  "assessing",
  "validating",
  "completed",
  "failed",
  "interrupted",
  "cancelled",
] as const;

export const researchRequests = pgTable(
  "research_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    inputKind: text("input_kind").notNull(),
    inputText: text("input_text").notNull(),
    inputUrl: text("input_url"),
    normalizedInput: text("normalized_input").notNull(),
    locale: text("locale").notNull().default("pl"),
    status: text("status").notNull().default("queued"),
    /** Incremented by clarification answers and explicit retries; paid calls are keyed by it. */
    pass: integer("pass").notNull().default(1),
    article: jsonb("article"),
    interpretation: jsonb("interpretation"),
    discovery: jsonb("discovery"),
    clarification: jsonb("clarification"),
    clarificationAnswer: text("clarification_answer"),
    claimText: text("claim_text"),
    errorCode: text("error_code"),
    refreshOfClaimId: uuid("refresh_of_claim_id"),
    synthetic: boolean("synthetic").notNull().default(false),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6 }).notNull().default("0"),
    deadlineAt: ts("deadline_at").notNull(),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    completedAt: ts("completed_at"),
  },
  (t) => [
    uniqueIndex("research_owner_idem_uq").on(t.ownerId, t.idempotencyKey),
    index("research_owner_created_idx").on(t.ownerId, t.createdAt),
    index("research_owner_input_idx").on(t.ownerId, t.normalizedInput),
    check("research_status_ck", inList("status", RESEARCH_STATUSES)),
    check("research_input_kind_ck", inList("input_kind", ["question", "statement", "url"])),
  ],
);

export const researchEvents = pgTable(
  "research_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    researchId: uuid("research_id").notNull().references(() => researchRequests.id, { onDelete: "cascade" }),
    stage: text("stage").notNull(),
    messageKey: text("message_key").notNull(),
    detail: jsonb("detail"),
    createdAt: created(),
  },
  (t) => [index("research_events_research_idx").on(t.researchId, t.id)],
);

/** Every paid provider request. Survives account deletion so spending stays accounted. */
export const providerCalls = pgTable(
  "provider_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    researchId: uuid("research_id").references(() => researchRequests.id, { onDelete: "set null" }),
    purpose: text("purpose").notNull().default("research"),
    stage: text("stage").notNull(),
    attempt: integer("attempt").notNull().default(1),
    status: text("status").notNull().default("started"),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    periodId: text("period_id").notNull(),
    responseId: text("response_id"),
    inputTokens: integer("input_tokens"),
    cachedTokens: integer("cached_tokens"),
    outputTokens: integer("output_tokens"),
    reasoningTokens: integer("reasoning_tokens"),
    toolCalls: integer("tool_calls"),
    reservedUsd: numeric("reserved_usd", { precision: 12, scale: 6 }).notNull(),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6 }),
    costBasis: text("cost_basis"),
    errorCode: text("error_code"),
    latencyMs: integer("latency_ms"),
    output: jsonb("output"),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
  },
  (t) => [
    check("provider_calls_status_ck", inList("status", ["started", "succeeded", "failed", "uncertain"])),
    check("provider_calls_purpose_ck", inList("purpose", ["research", "evaluation"])),
    uniqueIndex("provider_calls_stage_attempt_uq")
      .on(t.researchId, t.stage, t.attempt)
      .where(sql`research_id IS NOT NULL`),
    index("provider_calls_status_idx").on(t.status),
  ],
);

export const budgetPeriods = pgTable(
  "budget_periods",
  {
    id: text("id").primaryKey(),
    label: text("label").notNull(),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    limitUsd: numeric("limit_usd", { precision: 12, scale: 6 }).notNull(),
    admissionCapUsd: numeric("admission_cap_usd", { precision: 12, scale: 6 }).notNull(),
    committedUsd: numeric("committed_usd", { precision: 12, scale: 6 }).notNull().default("0"),
    reservedUsd: numeric("reserved_usd", { precision: 12, scale: 6 }).notNull().default("0"),
    approvedBy: text("approved_by").notNull(),
    createdAt: created(),
  },
  (t) => [
    check("budget_cap_ck", sql`admission_cap_usd <= limit_usd`),
    check("budget_nonneg_ck", sql`committed_usd >= 0 AND reserved_usd >= 0`),
    check("budget_window_ck", sql`ends_at > starts_at`),
  ],
);

// -------------------------------------------------- documents, evidence ----

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    url: text("url").notNull(),
    finalUrl: text("final_url").notNull(),
    normalizedUrl: text("normalized_url").notNull(),
    title: text("title"),
    siteName: text("site_name"),
    publishedAt: ts("published_at"),
    retrievedAt: ts("retrieved_at").notNull().defaultNow(),
    language: text("language"),
    contentType: text("content_type"),
    contentHash: text("content_hash"),
    simhash: text("simhash"),
    text: text("text"),
    byteSize: integer("byte_size"),
    httpStatus: integer("http_status"),
    fetchStatus: text("fetch_status").notNull(),
    fetchError: text("fetch_error"),
    synthetic: boolean("synthetic").notNull().default(false),
    createdAt: created(),
  },
  (t) => [
    check(
      "documents_fetch_status_ck",
      inList("fetch_status", ["ok", "inaccessible", "blocked", "too_large", "unsupported", "timeout", "error"]),
    ),
    uniqueIndex("documents_content_uq").on(t.normalizedUrl, t.contentHash).where(sql`content_hash IS NOT NULL`),
    index("documents_normalized_url_idx").on(t.normalizedUrl),
  ],
);

export const researchDocuments = pgTable(
  "research_documents",
  {
    researchId: uuid("research_id").notNull().references(() => researchRequests.id, { onDelete: "cascade" }),
    documentId: uuid("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
    discoveredVia: text("discovered_via").notNull(),
    stanceHint: text("stance_hint"),
    independenceGroup: text("independence_group").notNull(),
    rank: integer("rank").notNull(),
  },
  (t) => [primaryKey({ columns: [t.researchId, t.documentId] })],
);

export const assessments = pgTable(
  "assessments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    researchId: uuid("research_id").references(() => researchRequests.id, { onDelete: "set null" }),
    claimVersionId: uuid("claim_version_id"),
    versionNo: integer("version_no"),
    outcome: text("outcome").notNull(),
    claimText: text("claim_text").notNull(),
    summary: text("summary").notNull(),
    reasoning: text("reasoning").notNull(),
    limitations: jsonb("limitations").$type<string[]>().notNull().default([]),
    conflicts: text("conflicts"),
    asOf: ts("as_of").notNull(),
    provisional: boolean("provisional").notNull().default(true),
    model: text("model").notNull(),
    synthetic: boolean("synthetic").notNull().default(false),
    validation: jsonb("validation").notNull(),
    language: text("language").notNull().default("pl"),
    createdAt: created(),
  },
  (t) => [
    check("assessments_outcome_ck", inList("outcome", OUTCOMES)),
    uniqueIndex("assessments_version_uq").on(t.claimVersionId, t.versionNo).where(sql`claim_version_id IS NOT NULL`),
    uniqueIndex("assessments_research_uq").on(t.researchId).where(sql`research_id IS NOT NULL`),
  ],
);

export const assessmentCitations = pgTable(
  "assessment_citations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assessmentId: uuid("assessment_id").notNull().references(() => assessments.id, { onDelete: "cascade" }),
    documentId: uuid("document_id").notNull().references(() => documents.id, { onDelete: "restrict" }),
    quote: text("quote").notNull(),
    quoteStart: integer("quote_start").notNull(),
    quoteEnd: integer("quote_end").notNull(),
    stance: text("stance").notNull(),
    independenceGroup: text("independence_group").notNull(),
    translation: text("translation"),
    translationLang: text("translation_lang"),
    note: text("note"),
  },
  (t) => [
    check("assessment_citations_stance_ck", inList("stance", EVIDENCE_STANCES)),
    index("assessment_citations_assessment_idx").on(t.assessmentId),
  ],
);

// ----------------------------------------------------------- claims ----

export const speakers = pgTable(
  "speakers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description"),
    synthetic: boolean("synthetic").notNull().default(false),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [
    check("speakers_kind_ck", inList("kind", ["account", "person", "publisher", "organisation"])),
    uniqueIndex("speakers_user_uq").on(t.userId).where(sql`user_id IS NOT NULL`),
  ],
);

export const claims = pgTable(
  "claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    publisherId: text("publisher_id").references(() => user.id, { onDelete: "set null" }),
    sourceResearchId: uuid("source_research_id").references(() => researchRequests.id, { onDelete: "set null" }),
    publicationKey: text("publication_key").notNull().unique(),
    topic: text("topic").notNull(),
    language: text("language").notNull().default("pl"),
    status: text("status").notNull().default("active"),
    synthetic: boolean("synthetic").notNull().default(false),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("claims_status_ck", inList("status", ["active", "hidden"])),
    index("claims_created_idx").on(t.createdAt),
  ],
);

export const claimVersions = pgTable(
  "claim_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    wording: text("wording").notNull(),
    timePeriod: text("time_period"),
    contextNote: text("context_note"),
    changeReason: text("change_reason"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [uniqueIndex("claim_versions_no_uq").on(t.claimId, t.versionNo)],
);

export const assertions = pgTable(
  "assertions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
    claimVersionId: uuid("claim_version_id").notNull().references(() => claimVersions.id, { onDelete: "cascade" }),
    speakerId: uuid("speaker_id").notNull().references(() => speakers.id, { onDelete: "cascade" }),
    polarity: text("polarity").notNull().default("affirms"),
    status: text("status").notNull().default("pending"),
    addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
    verifiedBy: text("verified_by").references(() => user.id, { onDelete: "set null" }),
    verifiedAt: ts("verified_at"),
    correctedAt: ts("corrected_at"),
    correctionNote: text("correction_note"),
    createdAt: created(),
  },
  (t) => [
    check("assertions_polarity_ck", inList("polarity", ["affirms", "denies"])),
    check("assertions_status_ck", inList("status", ["pending", "verified", "rejected"])),
    // One assertion per speaker per claim version; grades also count each claim once per speaker.
    uniqueIndex("assertions_speaker_version_uq").on(t.speakerId, t.claimVersionId),
  ],
);

export const assertionSources = pgTable("assertion_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  assertionId: uuid("assertion_id").notNull().references(() => assertions.id, { onDelete: "cascade" }),
  quote: text("quote").notNull(),
  sourceUrl: text("source_url").notNull(),
  assertedOn: date("asserted_on"),
  addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: created(),
});

// -------------------------------------------------------- community ----

export const opinions = pgTable(
  "opinions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimVersionId: uuid("claim_version_id").notNull().references(() => claimVersions.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    stance: text("stance").notNull(),
    changeCount: integer("change_count").notNull().default(0),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("opinions_stance_ck", inList("stance", OPINION_STANCES)),
    uniqueIndex("opinions_version_user_uq").on(t.claimVersionId, t.userId),
  ],
);

export const evidenceContributions = pgTable(
  "evidence_contributions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
    claimVersionId: uuid("claim_version_id").notNull().references(() => claimVersions.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    url: text("url").notNull(),
    normalizedUrl: text("normalized_url").notNull(),
    quote: text("quote").notNull(),
    stance: text("stance").notNull(),
    explanation: text("explanation").notNull(),
    status: text("status").notNull().default("pending"),
    duplicateOf: uuid("duplicate_of"),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    sourceCheck: text("source_check").notNull().default("pending"),
    decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
    decidedAt: ts("decided_at"),
    decisionNote: text("decision_note"),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: created(),
  },
  (t) => [
    check("evidence_status_ck", inList("status", ["pending", "accepted", "rejected", "duplicate"])),
    check("evidence_stance_ck", inList("stance", EVIDENCE_STANCES)),
    check(
      "evidence_source_check_ck",
      inList("source_check", ["pending", "quote_found", "quote_not_found", "inaccessible", "skipped"]),
    ),
    uniqueIndex("evidence_user_url_uq").on(t.claimVersionId, t.userId, t.normalizedUrl),
    index("evidence_claim_idx").on(t.claimId, t.createdAt),
  ],
);

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
    claimVersionId: uuid("claim_version_id").notNull().references(() => claimVersions.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    parentId: uuid("parent_id"),
    body: text("body").notNull(),
    sourceUrls: jsonb("source_urls").$type<string[]>().notNull().default([]),
    status: text("status").notNull().default("visible"),
    hiddenReason: text("hidden_reason"),
    createdAt: created(),
    editedAt: ts("edited_at"),
  },
  (t) => [
    check("comments_status_ck", inList("status", ["visible", "hidden", "deleted"])),
    index("comments_claim_idx").on(t.claimId, t.createdAt),
  ],
);

export const bookmarks = pgTable(
  "bookmarks",
  {
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.claimId] })],
);

// ------------------------------------------- official review & appeals ----

export const decisions = pgTable(
  "decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
    claimVersionId: uuid("claim_version_id").notNull().references(() => claimVersions.id, { onDelete: "cascade" }),
    round: integer("round").notNull().default(1),
    originAppealId: uuid("origin_appeal_id"),
    status: text("status").notNull().default("pending"),
    outcome: text("outcome"),
    confirmedAt: ts("confirmed_at"),
    createdAt: created(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "decisions_status_ck",
      inList("status", ["pending", "single_review", "split", "confirmed", "disputed", "reversed"]),
    ),
    check("decisions_outcome_ck", sql`outcome IS NULL OR ${inList("outcome", OUTCOMES)}`),
    check("decisions_confirmed_outcome_ck", sql`status NOT IN ('confirmed','disputed') OR outcome IS NOT NULL`),
    // At most one live (not reversed) decision per claim version.
    uniqueIndex("decisions_live_uq").on(t.claimVersionId).where(sql`status <> 'reversed'`),
  ],
);

export const appeals = pgTable(
  "appeals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
    decisionId: uuid("decision_id").notNull().references(() => decisions.id, { onDelete: "cascade" }),
    challengeId: uuid("challenge_id"),
    origin: text("origin").notNull(),
    openedBy: text("opened_by").references(() => user.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("open"),
    resolutionNote: text("resolution_note"),
    resultingDecisionId: uuid("resulting_decision_id"),
    createdAt: created(),
    resolvedAt: ts("resolved_at"),
  },
  (t) => [
    check("appeals_origin_ck", inList("origin", ["community_escalation", "reviewer_opened"])),
    check("appeals_status_ck", inList("status", ["open", "upheld", "overturned"])),
    uniqueIndex("appeals_open_per_decision_uq").on(t.decisionId).where(sql`status = 'open'`),
    uniqueIndex("appeals_challenge_uq").on(t.challengeId).where(sql`challenge_id IS NOT NULL`),
  ],
);

export const officialReviews = pgTable(
  "official_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
    claimVersionId: uuid("claim_version_id").notNull().references(() => claimVersions.id, { onDelete: "cascade" }),
    decisionId: uuid("decision_id").references(() => decisions.id, { onDelete: "cascade" }),
    appealId: uuid("appeal_id").references(() => appeals.id, { onDelete: "cascade" }),
    reviewerId: text("reviewer_id").references(() => user.id, { onDelete: "set null" }),
    reviewerLabel: text("reviewer_label").notNull(),
    outcome: text("outcome").notNull(),
    claimStatement: text("claim_statement").notNull(),
    evidence: jsonb("evidence").$type<ReviewSource[]>().notNull(),
    contraryEvidence: jsonb("contrary_evidence").$type<ReviewSource[]>().notNull(),
    reasoning: text("reasoning").notNull(),
    appealVerdict: text("appeal_verdict"),
    createdAt: created(),
  },
  (t) => [
    check("official_reviews_outcome_ck", inList("outcome", OUTCOMES)),
    check("official_reviews_target_ck", sql`(decision_id IS NULL) <> (appeal_id IS NULL)`),
    check(
      "official_reviews_verdict_ck",
      sql`(appeal_id IS NULL AND appeal_verdict IS NULL) OR (appeal_id IS NOT NULL AND appeal_verdict IN ('uphold','overturn'))`,
    ),
    uniqueIndex("official_reviews_decision_reviewer_uq").on(t.decisionId, t.reviewerId).where(sql`decision_id IS NOT NULL`),
    uniqueIndex("official_reviews_appeal_reviewer_uq").on(t.appealId, t.reviewerId).where(sql`appeal_id IS NOT NULL`),
  ],
);

export type ReviewSource = { url: string; quote?: string; note?: string };

export const decisionEvents = pgTable(
  "decision_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    decisionId: uuid("decision_id").notNull().references(() => decisions.id, { onDelete: "cascade" }),
    appealId: uuid("appeal_id"),
    event: text("event").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    note: text("note"),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [index("decision_events_decision_idx").on(t.decisionId, t.id)],
);

export const challenges = pgTable(
  "challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
    claimVersionId: uuid("claim_version_id").notNull().references(() => claimVersions.id, { onDelete: "cascade" }),
    decisionId: uuid("decision_id").references(() => decisions.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    explanation: text("explanation").notNull(),
    evidence: jsonb("evidence").$type<ReviewSource[]>().notNull(),
    status: text("status").notNull().default("open"),
    supportEligible: integer("support_eligible").notNull().default(0),
    opposeEligible: integer("oppose_eligible").notNull().default(0),
    supportTotal: integer("support_total").notNull().default(0),
    opposeTotal: integer("oppose_total").notNull().default(0),
    closedNote: text("closed_note"),
    closedBy: text("closed_by").references(() => user.id, { onDelete: "set null" }),
    escalatedAt: ts("escalated_at"),
    createdAt: created(),
    closedAt: ts("closed_at"),
  },
  (t) => [
    check("challenges_status_ck", inList("status", ["open", "escalated", "resolved", "rejected"])),
    check("challenges_evidence_ck", sql`jsonb_array_length(evidence) >= 1`),
    index("challenges_claim_idx").on(t.claimId),
  ],
);

export const challengeVotes = pgTable(
  "challenge_votes",
  {
    challengeId: uuid("challenge_id").notNull().references(() => challenges.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    supports: boolean("supports").notNull(),
    eligible: boolean("eligible").notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.challengeId, t.userId] })],
);

export const corrections = pgTable(
  "corrections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id").references(() => claims.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    explanation: text("explanation").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    related: jsonb("related").notNull().default({}),
    dedupeKey: text("dedupe_key").unique(),
    createdAt: created(),
  },
  (t) => [
    check(
      "corrections_kind_ck",
      inList("kind", ["wording", "assessment", "decision_reversal", "speaker_correction", "attribution", "reviewer_removal"]),
    ),
  ],
);

// ------------------------------------------------------- reputation ----

export const reputationEvents = pgTable(
  "reputation_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    speakerId: uuid("speaker_id").notNull().references(() => speakers.id, { onDelete: "cascade" }),
    assertionId: uuid("assertion_id").notNull().references(() => assertions.id, { onDelete: "cascade" }),
    decisionId: uuid("decision_id").notNull().references(() => decisions.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    effect: text("effect").notNull(),
    note: text("note"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: created(),
  },
  (t) => [
    check("reputation_events_kind_ck", inList("kind", ["applied", "paused", "resumed", "reversed"])),
    check("reputation_events_effect_ck", inList("effect", ["accurate", "inaccurate", "excluded"])),
    index("reputation_events_speaker_idx").on(t.speakerId, t.id),
  ],
);

// ------------------------------------------------------- moderation ----

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reporterId: text("reporter_id").references(() => user.id, { onDelete: "set null" }),
    targetKind: text("target_kind").notNull(),
    targetId: text("target_id").notNull(),
    reason: text("reason").notNull(),
    details: text("details"),
    status: text("status").notNull().default("open"),
    handledBy: text("handled_by").references(() => user.id, { onDelete: "set null" }),
    resolutionNote: text("resolution_note"),
    createdAt: created(),
    handledAt: ts("handled_at"),
  },
  (t) => [
    check("reports_target_ck", inList("target_kind", ["claim", "comment", "evidence", "challenge", "user"])),
    check(
      "reports_reason_ck",
      inList("reason", ["spam", "harassment", "personal_data", "illegal", "fabricated_source", "manipulation", "other"]),
    ),
    check("reports_status_ck", inList("status", ["open", "actioned", "dismissed"])),
    uniqueIndex("reports_open_uq").on(t.reporterId, t.targetKind, t.targetId).where(sql`status = 'open'`),
  ],
);

export const blocks = pgTable(
  "blocks",
  {
    blockerId: text("blocker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.blockerId, t.blockedId] }), check("blocks_self_ck", sql`blocker_id <> blocked_id`)],
);

export const moderationActions = pgTable("moderation_actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
  targetKind: text("target_kind").notNull(),
  targetId: text("target_id").notNull(),
  action: text("action").notNull(),
  reason: text("reason").notNull(),
  createdAt: created(),
});

export const manipulationFlags = pgTable(
  "manipulation_flags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    claimId: uuid("claim_id").references(() => claims.id, { onDelete: "cascade" }),
    subjectUserId: text("subject_user_id").references(() => user.id, { onDelete: "set null" }),
    details: jsonb("details").notNull(),
    status: text("status").notNull().default("open"),
    dedupeKey: text("dedupe_key").notNull().unique(),
    resolutionNote: text("resolution_note"),
    createdAt: created(),
    resolvedAt: ts("resolved_at"),
  },
  (t) => [
    check(
      "manipulation_flags_kind_ck",
      inList("kind", ["duplicate_evidence", "coordinated_burst", "fabricated_source", "limit_evasion"]),
    ),
    check("manipulation_flags_status_ck", inList("status", ["open", "dismissed", "confirmed"])),
  ],
);

export const manipulationReviews = pgTable(
  "manipulation_reviews",
  {
    flagId: uuid("flag_id").notNull().references(() => manipulationFlags.id, { onDelete: "cascade" }),
    reviewerId: text("reviewer_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    finding: text("finding").notNull(),
    note: text("note").notNull(),
    createdAt: created(),
  },
  (t) => [
    primaryKey({ columns: [t.flagId, t.reviewerId] }),
    check("manipulation_reviews_finding_ck", inList("finding", ["confirmed", "not_confirmed"])),
  ],
);

export const rateEvents = pgTable(
  "rate_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    createdAt: created(),
  },
  (t) => [index("rate_events_lookup_idx").on(t.userId, t.action, t.createdAt)],
);

// --------------------------------------------- notifications & feed ----

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    claimId: uuid("claim_id").references(() => claims.id, { onDelete: "cascade" }),
    data: jsonb("data").notNull().default({}),
    dedupeKey: text("dedupe_key").notNull(),
    readAt: ts("read_at"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_uq").on(t.userId, t.dedupeKey),
    index("notifications_user_idx").on(t.userId, t.createdAt),
  ],
);

export const publicEvents = pgTable(
  "public_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    kind: text("kind").notNull(),
    claimId: uuid("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
    data: jsonb("data").notNull().default({}),
    dedupeKey: text("dedupe_key").notNull().unique(),
    createdAt: created(),
  },
  (t) => [index("public_events_created_idx").on(t.createdAt)],
);

/** Liveness of background workers, shown to users so research never waits silently on a stopped worker. */
export const workerHeartbeats = pgTable("worker_heartbeats", {
  id: text("id").primaryKey(),
  seenAt: ts("seen_at").notNull().defaultNow(),
  startedAt: ts("started_at").notNull().defaultNow(),
});
