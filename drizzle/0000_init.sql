CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "appeals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"decision_id" uuid NOT NULL,
	"challenge_id" uuid,
	"origin" text NOT NULL,
	"opened_by" text,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"resolution_note" text,
	"resulting_decision_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "appeals_origin_ck" CHECK (origin IN ('community_escalation', 'reviewer_opened')),
	CONSTRAINT "appeals_status_ck" CHECK (status IN ('open', 'upheld', 'overturned'))
);
--> statement-breakpoint
CREATE TABLE "assertion_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assertion_id" uuid NOT NULL,
	"quote" text NOT NULL,
	"source_url" text NOT NULL,
	"asserted_on" date,
	"added_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assertions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"claim_version_id" uuid NOT NULL,
	"speaker_id" uuid NOT NULL,
	"polarity" text DEFAULT 'affirms' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"added_by" text,
	"verified_by" text,
	"verified_at" timestamp with time zone,
	"corrected_at" timestamp with time zone,
	"correction_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assertions_polarity_ck" CHECK (polarity IN ('affirms', 'denies')),
	CONSTRAINT "assertions_status_ck" CHECK (status IN ('pending', 'verified', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "assessment_citations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"quote" text NOT NULL,
	"quote_start" integer NOT NULL,
	"quote_end" integer NOT NULL,
	"stance" text NOT NULL,
	"independence_group" text NOT NULL,
	"translation" text,
	"translation_lang" text,
	"note" text,
	CONSTRAINT "assessment_citations_stance_ck" CHECK (stance IN ('supports', 'contradicts', 'context'))
);
--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"research_id" uuid,
	"claim_version_id" uuid,
	"version_no" integer,
	"outcome" text NOT NULL,
	"claim_text" text NOT NULL,
	"summary" text NOT NULL,
	"reasoning" text NOT NULL,
	"limitations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"conflicts" text,
	"as_of" timestamp with time zone NOT NULL,
	"provisional" boolean DEFAULT true NOT NULL,
	"model" text NOT NULL,
	"synthetic" boolean DEFAULT false NOT NULL,
	"validation" jsonb NOT NULL,
	"language" text DEFAULT 'pl' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessments_outcome_ck" CHECK (outcome IN ('supported', 'contradicted', 'misleading', 'insufficient', 'not_checkable'))
);
--> statement-breakpoint
CREATE TABLE "blocks" (
	"blocker_id" text NOT NULL,
	"blocked_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blocks_blocker_id_blocked_id_pk" PRIMARY KEY("blocker_id","blocked_id"),
	CONSTRAINT "blocks_self_ck" CHECK (blocker_id <> blocked_id)
);
--> statement-breakpoint
CREATE TABLE "bookmarks" (
	"user_id" text NOT NULL,
	"claim_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookmarks_user_id_claim_id_pk" PRIMARY KEY("user_id","claim_id")
);
--> statement-breakpoint
CREATE TABLE "budget_periods" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"limit_usd" numeric(12, 6) NOT NULL,
	"admission_cap_usd" numeric(12, 6) NOT NULL,
	"committed_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"reserved_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"approved_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_cap_ck" CHECK (admission_cap_usd <= limit_usd),
	CONSTRAINT "budget_nonneg_ck" CHECK (committed_usd >= 0 AND reserved_usd >= 0),
	CONSTRAINT "budget_window_ck" CHECK (ends_at > starts_at)
);
--> statement-breakpoint
CREATE TABLE "challenge_votes" (
	"challenge_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"supports" boolean NOT NULL,
	"eligible" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "challenge_votes_challenge_id_user_id_pk" PRIMARY KEY("challenge_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"claim_version_id" uuid NOT NULL,
	"decision_id" uuid,
	"created_by" text,
	"explanation" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"support_eligible" integer DEFAULT 0 NOT NULL,
	"oppose_eligible" integer DEFAULT 0 NOT NULL,
	"support_total" integer DEFAULT 0 NOT NULL,
	"oppose_total" integer DEFAULT 0 NOT NULL,
	"closed_note" text,
	"closed_by" text,
	"escalated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "challenges_status_ck" CHECK (status IN ('open', 'escalated', 'resolved', 'rejected')),
	CONSTRAINT "challenges_evidence_ck" CHECK (jsonb_array_length(evidence) >= 1)
);
--> statement-breakpoint
CREATE TABLE "claim_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"wording" text NOT NULL,
	"time_period" text,
	"context_note" text,
	"change_reason" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"publisher_id" text,
	"source_research_id" uuid,
	"publication_key" text NOT NULL,
	"topic" text NOT NULL,
	"language" text DEFAULT 'pl' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"synthetic" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claims_slug_unique" UNIQUE("slug"),
	CONSTRAINT "claims_publication_key_unique" UNIQUE("publication_key"),
	CONSTRAINT "claims_status_ck" CHECK (status IN ('active', 'hidden'))
);
--> statement-breakpoint
CREATE TABLE "comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"claim_version_id" uuid NOT NULL,
	"user_id" text,
	"parent_id" uuid,
	"body" text NOT NULL,
	"source_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'visible' NOT NULL,
	"hidden_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	CONSTRAINT "comments_status_ck" CHECK (status IN ('visible', 'hidden', 'deleted'))
);
--> statement-breakpoint
CREATE TABLE "corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid,
	"kind" text NOT NULL,
	"explanation" text NOT NULL,
	"created_by" text,
	"related" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"dedupe_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "corrections_dedupe_key_unique" UNIQUE("dedupe_key"),
	CONSTRAINT "corrections_kind_ck" CHECK (kind IN ('wording', 'assessment', 'decision_reversal', 'speaker_correction', 'attribution', 'reviewer_removal'))
);
--> statement-breakpoint
CREATE TABLE "decision_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"decision_id" uuid NOT NULL,
	"appeal_id" uuid,
	"event" text NOT NULL,
	"from_status" text,
	"to_status" text,
	"note" text,
	"actor_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"claim_version_id" uuid NOT NULL,
	"round" integer DEFAULT 1 NOT NULL,
	"origin_appeal_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"outcome" text,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decisions_status_ck" CHECK (status IN ('pending', 'single_review', 'split', 'confirmed', 'disputed', 'reversed')),
	CONSTRAINT "decisions_outcome_ck" CHECK (outcome IS NULL OR outcome IN ('supported', 'contradicted', 'misleading', 'insufficient', 'not_checkable')),
	CONSTRAINT "decisions_confirmed_outcome_ck" CHECK (status NOT IN ('confirmed','disputed') OR outcome IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"url" text NOT NULL,
	"final_url" text NOT NULL,
	"normalized_url" text NOT NULL,
	"title" text,
	"site_name" text,
	"published_at" timestamp with time zone,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"language" text,
	"content_type" text,
	"content_hash" text,
	"simhash" text,
	"text" text,
	"byte_size" integer,
	"http_status" integer,
	"fetch_status" text NOT NULL,
	"fetch_error" text,
	"synthetic" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documents_fetch_status_ck" CHECK (fetch_status IN ('ok', 'inaccessible', 'blocked', 'too_large', 'unsupported', 'timeout', 'error'))
);
--> statement-breakpoint
CREATE TABLE "evidence_contributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"claim_version_id" uuid NOT NULL,
	"user_id" text,
	"url" text NOT NULL,
	"normalized_url" text NOT NULL,
	"quote" text NOT NULL,
	"stance" text NOT NULL,
	"explanation" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"duplicate_of" uuid,
	"document_id" uuid,
	"source_check" text DEFAULT 'pending' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_status_ck" CHECK (status IN ('pending', 'accepted', 'rejected', 'duplicate')),
	CONSTRAINT "evidence_stance_ck" CHECK (stance IN ('supports', 'contradicts', 'context')),
	CONSTRAINT "evidence_source_check_ck" CHECK (source_check IN ('pending', 'quote_found', 'quote_not_found', 'inaccessible', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE "identity_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"status" text NOT NULL,
	"subject_ref" text,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_verifications_status_ck" CHECK (status IN ('pending', 'approved', 'rejected', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "manipulation_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"claim_id" uuid,
	"subject_user_id" text,
	"details" jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"dedupe_key" text NOT NULL,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "manipulation_flags_dedupe_key_unique" UNIQUE("dedupe_key"),
	CONSTRAINT "manipulation_flags_kind_ck" CHECK (kind IN ('duplicate_evidence', 'coordinated_burst', 'fabricated_source', 'limit_evasion')),
	CONSTRAINT "manipulation_flags_status_ck" CHECK (status IN ('open', 'dismissed', 'confirmed'))
);
--> statement-breakpoint
CREATE TABLE "manipulation_reviews" (
	"flag_id" uuid NOT NULL,
	"reviewer_id" text NOT NULL,
	"finding" text NOT NULL,
	"note" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manipulation_reviews_flag_id_reviewer_id_pk" PRIMARY KEY("flag_id","reviewer_id"),
	CONSTRAINT "manipulation_reviews_finding_ck" CHECK (finding IN ('confirmed', 'not_confirmed'))
);
--> statement-breakpoint
CREATE TABLE "moderation_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" text,
	"target_kind" text NOT NULL,
	"target_id" text NOT NULL,
	"action" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"claim_id" uuid,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"dedupe_key" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "official_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"claim_version_id" uuid NOT NULL,
	"decision_id" uuid,
	"appeal_id" uuid,
	"reviewer_id" text,
	"reviewer_label" text NOT NULL,
	"outcome" text NOT NULL,
	"claim_statement" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"contrary_evidence" jsonb NOT NULL,
	"reasoning" text NOT NULL,
	"appeal_verdict" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "official_reviews_outcome_ck" CHECK (outcome IN ('supported', 'contradicted', 'misleading', 'insufficient', 'not_checkable')),
	CONSTRAINT "official_reviews_target_ck" CHECK ((decision_id IS NULL) <> (appeal_id IS NULL)),
	CONSTRAINT "official_reviews_verdict_ck" CHECK ((appeal_id IS NULL AND appeal_verdict IS NULL) OR (appeal_id IS NOT NULL AND appeal_verdict IN ('uphold','overturn')))
);
--> statement-breakpoint
CREATE TABLE "opinions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_version_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"stance" text NOT NULL,
	"change_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opinions_stance_ck" CHECK (stance IN ('supported', 'contradicted', 'misleading', 'insufficient', 'unsure'))
);
--> statement-breakpoint
CREATE TABLE "provider_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"research_id" uuid,
	"purpose" text DEFAULT 'research' NOT NULL,
	"stage" text NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'started' NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"period_id" text NOT NULL,
	"response_id" text,
	"input_tokens" integer,
	"cached_tokens" integer,
	"output_tokens" integer,
	"reasoning_tokens" integer,
	"tool_calls" integer,
	"reserved_usd" numeric(12, 6) NOT NULL,
	"cost_usd" numeric(12, 6),
	"cost_basis" text,
	"error_code" text,
	"latency_ms" integer,
	"output" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "provider_calls_status_ck" CHECK (status IN ('started', 'succeeded', 'failed', 'uncertain')),
	CONSTRAINT "provider_calls_purpose_ck" CHECK (purpose IN ('research', 'evaluation'))
);
--> statement-breakpoint
CREATE TABLE "public_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"claim_id" uuid NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_events_dedupe_key_unique" UNIQUE("dedupe_key")
);
--> statement-breakpoint
CREATE TABLE "rate_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"action" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reporter_id" text,
	"target_kind" text NOT NULL,
	"target_id" text NOT NULL,
	"reason" text NOT NULL,
	"details" text,
	"status" text DEFAULT 'open' NOT NULL,
	"handled_by" text,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_at" timestamp with time zone,
	CONSTRAINT "reports_target_ck" CHECK (target_kind IN ('claim', 'comment', 'evidence', 'challenge', 'user')),
	CONSTRAINT "reports_reason_ck" CHECK (reason IN ('spam', 'harassment', 'personal_data', 'illegal', 'fabricated_source', 'manipulation', 'other')),
	CONSTRAINT "reports_status_ck" CHECK (status IN ('open', 'actioned', 'dismissed'))
);
--> statement-breakpoint
CREATE TABLE "reputation_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"speaker_id" uuid NOT NULL,
	"assertion_id" uuid NOT NULL,
	"decision_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"effect" text NOT NULL,
	"note" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reputation_events_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "reputation_events_kind_ck" CHECK (kind IN ('applied', 'paused', 'resumed', 'reversed')),
	CONSTRAINT "reputation_events_effect_ck" CHECK (effect IN ('accurate', 'inaccurate', 'excluded'))
);
--> statement-breakpoint
CREATE TABLE "research_documents" (
	"research_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"discovered_via" text NOT NULL,
	"stance_hint" text,
	"independence_group" text NOT NULL,
	"rank" integer NOT NULL,
	CONSTRAINT "research_documents_research_id_document_id_pk" PRIMARY KEY("research_id","document_id")
);
--> statement-breakpoint
CREATE TABLE "research_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"research_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"message_key" text NOT NULL,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"input_kind" text NOT NULL,
	"input_text" text NOT NULL,
	"input_url" text,
	"normalized_input" text NOT NULL,
	"locale" text DEFAULT 'pl' NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"pass" integer DEFAULT 1 NOT NULL,
	"article" jsonb,
	"interpretation" jsonb,
	"discovery" jsonb,
	"clarification" jsonb,
	"clarification_answer" text,
	"claim_text" text,
	"error_code" text,
	"refresh_of_claim_id" uuid,
	"synthetic" boolean DEFAULT false NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "research_status_ck" CHECK (status IN ('queued', 'interpreting', 'needs_clarification', 'researching', 'retrieving', 'assessing', 'validating', 'completed', 'failed', 'interrupted', 'cancelled')),
	CONSTRAINT "research_input_kind_ck" CHECK (input_kind IN ('question', 'statement', 'url'))
);
--> statement-breakpoint
CREATE TABLE "reviewer_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invitee_id" text NOT NULL,
	"invited_by" text,
	"explanation" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	CONSTRAINT "reviewer_invitations_status_ck" CHECK (status IN ('pending', 'accepted', 'declined', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "role_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text,
	"handle_snapshot" text NOT NULL,
	"role_from" text NOT NULL,
	"role_to" text NOT NULL,
	"explanation" text NOT NULL,
	"actor_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "speakers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"user_id" text,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"synthetic" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "speakers_slug_unique" UNIQUE("slug"),
	CONSTRAINT "speakers_kind_ck" CHECK (kind IN ('account', 'person', 'publisher', 'organisation'))
);
--> statement-breakpoint
CREATE TABLE "two_factor" (
	"id" text PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"user_id" text NOT NULL,
	"verified" boolean DEFAULT true,
	"failed_verification_count" integer DEFAULT 0,
	"locked_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"two_factor_enabled" boolean DEFAULT false,
	"handle" text NOT NULL,
	"role" text DEFAULT 'user' NOT NULL,
	"locale" text DEFAULT 'pl' NOT NULL,
	"bio" text,
	"synthetic" boolean DEFAULT false NOT NULL,
	"suspended_until" timestamp with time zone,
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "user_role_ck" CHECK (role IN ('user', 'reviewer', 'admin', 'owner')),
	CONSTRAINT "user_locale_ck" CHECK (locale IN ('pl', 'en'))
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "worker_heartbeats" (
	"id" text PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_opened_by_user_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assertion_sources" ADD CONSTRAINT "assertion_sources_assertion_id_assertions_id_fk" FOREIGN KEY ("assertion_id") REFERENCES "public"."assertions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assertion_sources" ADD CONSTRAINT "assertion_sources_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assertions" ADD CONSTRAINT "assertions_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assertions" ADD CONSTRAINT "assertions_claim_version_id_claim_versions_id_fk" FOREIGN KEY ("claim_version_id") REFERENCES "public"."claim_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assertions" ADD CONSTRAINT "assertions_speaker_id_speakers_id_fk" FOREIGN KEY ("speaker_id") REFERENCES "public"."speakers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assertions" ADD CONSTRAINT "assertions_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assertions" ADD CONSTRAINT "assertions_verified_by_user_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_citations" ADD CONSTRAINT "assessment_citations_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_citations" ADD CONSTRAINT "assessment_citations_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_research_id_research_requests_id_fk" FOREIGN KEY ("research_id") REFERENCES "public"."research_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocker_id_user_id_fk" FOREIGN KEY ("blocker_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocked_id_user_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookmarks" ADD CONSTRAINT "bookmarks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookmarks" ADD CONSTRAINT "bookmarks_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_votes" ADD CONSTRAINT "challenge_votes_challenge_id_challenges_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."challenges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenge_votes" ADD CONSTRAINT "challenge_votes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_claim_version_id_claim_versions_id_fk" FOREIGN KEY ("claim_version_id") REFERENCES "public"."claim_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_closed_by_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_versions" ADD CONSTRAINT "claim_versions_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_versions" ADD CONSTRAINT "claim_versions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_publisher_id_user_id_fk" FOREIGN KEY ("publisher_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_source_research_id_research_requests_id_fk" FOREIGN KEY ("source_research_id") REFERENCES "public"."research_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_claim_version_id_claim_versions_id_fk" FOREIGN KEY ("claim_version_id") REFERENCES "public"."claim_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_events" ADD CONSTRAINT "decision_events_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_events" ADD CONSTRAINT "decision_events_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_claim_version_id_claim_versions_id_fk" FOREIGN KEY ("claim_version_id") REFERENCES "public"."claim_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_contributions" ADD CONSTRAINT "evidence_contributions_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_contributions" ADD CONSTRAINT "evidence_contributions_claim_version_id_claim_versions_id_fk" FOREIGN KEY ("claim_version_id") REFERENCES "public"."claim_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_contributions" ADD CONSTRAINT "evidence_contributions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_contributions" ADD CONSTRAINT "evidence_contributions_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_contributions" ADD CONSTRAINT "evidence_contributions_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_verifications" ADD CONSTRAINT "identity_verifications_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manipulation_flags" ADD CONSTRAINT "manipulation_flags_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manipulation_flags" ADD CONSTRAINT "manipulation_flags_subject_user_id_user_id_fk" FOREIGN KEY ("subject_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manipulation_reviews" ADD CONSTRAINT "manipulation_reviews_flag_id_manipulation_flags_id_fk" FOREIGN KEY ("flag_id") REFERENCES "public"."manipulation_flags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manipulation_reviews" ADD CONSTRAINT "manipulation_reviews_reviewer_id_user_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_actions" ADD CONSTRAINT "moderation_actions_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "official_reviews" ADD CONSTRAINT "official_reviews_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "official_reviews" ADD CONSTRAINT "official_reviews_claim_version_id_claim_versions_id_fk" FOREIGN KEY ("claim_version_id") REFERENCES "public"."claim_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "official_reviews" ADD CONSTRAINT "official_reviews_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "official_reviews" ADD CONSTRAINT "official_reviews_appeal_id_appeals_id_fk" FOREIGN KEY ("appeal_id") REFERENCES "public"."appeals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "official_reviews" ADD CONSTRAINT "official_reviews_reviewer_id_user_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opinions" ADD CONSTRAINT "opinions_claim_version_id_claim_versions_id_fk" FOREIGN KEY ("claim_version_id") REFERENCES "public"."claim_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opinions" ADD CONSTRAINT "opinions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_calls" ADD CONSTRAINT "provider_calls_research_id_research_requests_id_fk" FOREIGN KEY ("research_id") REFERENCES "public"."research_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_events" ADD CONSTRAINT "public_events_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_events" ADD CONSTRAINT "rate_events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_id_user_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_handled_by_user_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reputation_events" ADD CONSTRAINT "reputation_events_speaker_id_speakers_id_fk" FOREIGN KEY ("speaker_id") REFERENCES "public"."speakers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reputation_events" ADD CONSTRAINT "reputation_events_assertion_id_assertions_id_fk" FOREIGN KEY ("assertion_id") REFERENCES "public"."assertions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reputation_events" ADD CONSTRAINT "reputation_events_decision_id_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."decisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_documents" ADD CONSTRAINT "research_documents_research_id_research_requests_id_fk" FOREIGN KEY ("research_id") REFERENCES "public"."research_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_documents" ADD CONSTRAINT "research_documents_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_events" ADD CONSTRAINT "research_events_research_id_research_requests_id_fk" FOREIGN KEY ("research_id") REFERENCES "public"."research_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_requests" ADD CONSTRAINT "research_requests_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviewer_invitations" ADD CONSTRAINT "reviewer_invitations_invitee_id_user_id_fk" FOREIGN KEY ("invitee_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviewer_invitations" ADD CONSTRAINT "reviewer_invitations_invited_by_user_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_events" ADD CONSTRAINT "role_events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_events" ADD CONSTRAINT "role_events_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speakers" ADD CONSTRAINT "speakers_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speakers" ADD CONSTRAINT "speakers_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "appeals_open_per_decision_uq" ON "appeals" USING btree ("decision_id") WHERE status = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX "appeals_challenge_uq" ON "appeals" USING btree ("challenge_id") WHERE challenge_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "assertions_speaker_version_uq" ON "assertions" USING btree ("speaker_id","claim_version_id");--> statement-breakpoint
CREATE INDEX "assessment_citations_assessment_idx" ON "assessment_citations" USING btree ("assessment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assessments_version_uq" ON "assessments" USING btree ("claim_version_id","version_no") WHERE claim_version_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "assessments_research_uq" ON "assessments" USING btree ("research_id") WHERE research_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "challenges_claim_idx" ON "challenges" USING btree ("claim_id");--> statement-breakpoint
CREATE UNIQUE INDEX "claim_versions_no_uq" ON "claim_versions" USING btree ("claim_id","version_no");--> statement-breakpoint
CREATE INDEX "claims_created_idx" ON "claims" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "comments_claim_idx" ON "comments" USING btree ("claim_id","created_at");--> statement-breakpoint
CREATE INDEX "decision_events_decision_idx" ON "decision_events" USING btree ("decision_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "decisions_live_uq" ON "decisions" USING btree ("claim_version_id") WHERE status <> 'reversed';--> statement-breakpoint
CREATE UNIQUE INDEX "documents_content_uq" ON "documents" USING btree ("normalized_url","content_hash") WHERE content_hash IS NOT NULL;--> statement-breakpoint
CREATE INDEX "documents_normalized_url_idx" ON "documents" USING btree ("normalized_url");--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_user_url_uq" ON "evidence_contributions" USING btree ("claim_version_id","user_id","normalized_url");--> statement-breakpoint
CREATE INDEX "evidence_claim_idx" ON "evidence_contributions" USING btree ("claim_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_verifications_subject_uq" ON "identity_verifications" USING btree ("provider","subject_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_dedupe_uq" ON "notifications" USING btree ("user_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "official_reviews_decision_reviewer_uq" ON "official_reviews" USING btree ("decision_id","reviewer_id") WHERE decision_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "official_reviews_appeal_reviewer_uq" ON "official_reviews" USING btree ("appeal_id","reviewer_id") WHERE appeal_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "opinions_version_user_uq" ON "opinions" USING btree ("claim_version_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_calls_stage_attempt_uq" ON "provider_calls" USING btree ("research_id","stage","attempt") WHERE research_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "provider_calls_status_idx" ON "provider_calls" USING btree ("status");--> statement-breakpoint
CREATE INDEX "public_events_created_idx" ON "public_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "rate_events_lookup_idx" ON "rate_events" USING btree ("user_id","action","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reports_open_uq" ON "reports" USING btree ("reporter_id","target_kind","target_id") WHERE status = 'open';--> statement-breakpoint
CREATE INDEX "reputation_events_speaker_idx" ON "reputation_events" USING btree ("speaker_id","id");--> statement-breakpoint
CREATE INDEX "research_events_research_idx" ON "research_events" USING btree ("research_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "research_owner_idem_uq" ON "research_requests" USING btree ("owner_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "research_owner_created_idx" ON "research_requests" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "research_owner_input_idx" ON "research_requests" USING btree ("owner_id","normalized_input");--> statement-breakpoint
CREATE UNIQUE INDEX "reviewer_invitations_pending_uq" ON "reviewer_invitations" USING btree ("invitee_id") WHERE status = 'pending';--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "speakers_user_uq" ON "speakers" USING btree ("user_id") WHERE user_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "two_factor_user_idx" ON "two_factor" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "two_factor_secret_idx" ON "two_factor" USING btree ("secret");--> statement-breakpoint
CREATE UNIQUE INDEX "user_handle_lower_uq" ON "user" USING btree (lower("handle"));--> statement-breakpoint
CREATE UNIQUE INDEX "user_single_owner_uq" ON "user" USING btree ("role") WHERE role = 'owner';--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");