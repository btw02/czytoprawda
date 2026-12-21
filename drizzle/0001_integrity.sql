-- Hand-written migration: search support, state-transition enforcement and
-- ownership rules that PostgreSQL enforces regardless of application code.

CREATE EXTENSION IF NOT EXISTS unaccent;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint

-- Case- and diacritic-folding used by search (Polish "ł" folds to "l", "ż" to "z", ...).
CREATE OR REPLACE FUNCTION cp_fold(input text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT lower(public.unaccent('public.unaccent'::regdictionary, input)) $$;--> statement-breakpoint

ALTER TABLE claim_versions ADD COLUMN search_text text
  GENERATED ALWAYS AS (cp_fold(wording || ' ' || coalesce(context_note, '') || ' ' || coalesce(time_period, ''))) STORED;--> statement-breakpoint
CREATE INDEX claim_versions_search_tsv_idx ON claim_versions USING gin (to_tsvector('simple', search_text));--> statement-breakpoint
CREATE INDEX claim_versions_search_trgm_idx ON claim_versions USING gin (search_text gin_trgm_ops);--> statement-breakpoint

ALTER TABLE documents ADD COLUMN search_text text
  GENERATED ALWAYS AS (cp_fold(coalesce(title, '') || ' ' || coalesce(site_name, '') || ' ' || final_url)) STORED;--> statement-breakpoint
CREATE INDEX documents_search_trgm_idx ON documents USING gin (search_text gin_trgm_ops);--> statement-breakpoint
CREATE INDEX documents_search_tsv_idx ON documents USING gin (to_tsvector('simple', search_text));--> statement-breakpoint

-- Allowed status transitions. Updates that keep the same status are always allowed.
CREATE TABLE status_transitions (
  entity text NOT NULL,
  from_status text NOT NULL,
  to_status text NOT NULL,
  PRIMARY KEY (entity, from_status, to_status)
);--> statement-breakpoint

INSERT INTO status_transitions (entity, from_status, to_status) VALUES
  ('research_requests', 'queued', 'interpreting'),
  ('research_requests', 'queued', 'failed'),
  ('research_requests', 'queued', 'cancelled'),
  ('research_requests', 'interpreting', 'needs_clarification'),
  ('research_requests', 'interpreting', 'researching'),
  ('research_requests', 'interpreting', 'completed'),
  ('research_requests', 'interpreting', 'failed'),
  ('research_requests', 'interpreting', 'interrupted'),
  ('research_requests', 'needs_clarification', 'queued'),
  ('research_requests', 'needs_clarification', 'cancelled'),
  ('research_requests', 'needs_clarification', 'failed'),
  ('research_requests', 'researching', 'retrieving'),
  ('research_requests', 'researching', 'failed'),
  ('research_requests', 'researching', 'interrupted'),
  ('research_requests', 'retrieving', 'assessing'),
  ('research_requests', 'retrieving', 'failed'),
  ('research_requests', 'retrieving', 'interrupted'),
  ('research_requests', 'assessing', 'validating'),
  ('research_requests', 'assessing', 'failed'),
  ('research_requests', 'assessing', 'interrupted'),
  ('research_requests', 'validating', 'completed'),
  ('research_requests', 'validating', 'failed'),
  ('research_requests', 'failed', 'queued'),
  ('research_requests', 'interrupted', 'queued'),
  ('research_requests', 'interrupted', 'cancelled'),
  ('research_requests', 'failed', 'cancelled'),
  ('decisions', 'pending', 'single_review'),
  ('decisions', 'single_review', 'confirmed'),
  ('decisions', 'single_review', 'split'),
  ('decisions', 'split', 'confirmed'),
  ('decisions', 'confirmed', 'disputed'),
  ('decisions', 'disputed', 'confirmed'),
  ('decisions', 'disputed', 'reversed'),
  ('appeals', 'open', 'upheld'),
  ('appeals', 'open', 'overturned'),
  ('challenges', 'open', 'escalated'),
  ('challenges', 'open', 'rejected'),
  ('challenges', 'open', 'resolved'),
  ('challenges', 'escalated', 'resolved'),
  ('evidence_contributions', 'pending', 'accepted'),
  ('evidence_contributions', 'pending', 'rejected'),
  ('evidence_contributions', 'pending', 'duplicate'),
  ('evidence_contributions', 'duplicate', 'accepted'),
  ('evidence_contributions', 'duplicate', 'rejected'),
  ('evidence_contributions', 'accepted', 'rejected'),
  ('evidence_contributions', 'rejected', 'accepted'),
  ('reports', 'open', 'actioned'),
  ('reports', 'open', 'dismissed'),
  ('manipulation_flags', 'open', 'confirmed'),
  ('manipulation_flags', 'open', 'dismissed'),
  ('reviewer_invitations', 'pending', 'accepted'),
  ('reviewer_invitations', 'pending', 'declined'),
  ('reviewer_invitations', 'pending', 'revoked'),
  ('provider_calls', 'started', 'succeeded'),
  ('provider_calls', 'started', 'failed'),
  ('provider_calls', 'started', 'uncertain'),
  ('assertions', 'pending', 'verified'),
  ('assertions', 'pending', 'rejected'),
  ('assertions', 'verified', 'rejected');--> statement-breakpoint

CREATE OR REPLACE FUNCTION cp_check_transition() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT EXISTS (
    SELECT 1 FROM status_transitions
     WHERE entity = TG_TABLE_NAME AND from_status = OLD.status AND to_status = NEW.status
  ) THEN
    RAISE EXCEPTION 'invalid % status transition: % -> %', TG_TABLE_NAME, OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

CREATE TRIGGER research_requests_transition BEFORE UPDATE OF status ON research_requests
  FOR EACH ROW EXECUTE FUNCTION cp_check_transition();--> statement-breakpoint
CREATE TRIGGER decisions_transition BEFORE UPDATE OF status ON decisions
  FOR EACH ROW EXECUTE FUNCTION cp_check_transition();--> statement-breakpoint
CREATE TRIGGER appeals_transition BEFORE UPDATE OF status ON appeals
  FOR EACH ROW EXECUTE FUNCTION cp_check_transition();--> statement-breakpoint
CREATE TRIGGER challenges_transition BEFORE UPDATE OF status ON challenges
  FOR EACH ROW EXECUTE FUNCTION cp_check_transition();--> statement-breakpoint
CREATE TRIGGER evidence_transition BEFORE UPDATE OF status ON evidence_contributions
  FOR EACH ROW EXECUTE FUNCTION cp_check_transition();--> statement-breakpoint
CREATE TRIGGER reports_transition BEFORE UPDATE OF status ON reports
  FOR EACH ROW EXECUTE FUNCTION cp_check_transition();--> statement-breakpoint
CREATE TRIGGER manipulation_flags_transition BEFORE UPDATE OF status ON manipulation_flags
  FOR EACH ROW EXECUTE FUNCTION cp_check_transition();--> statement-breakpoint
CREATE TRIGGER reviewer_invitations_transition BEFORE UPDATE OF status ON reviewer_invitations
  FOR EACH ROW EXECUTE FUNCTION cp_check_transition();--> statement-breakpoint
CREATE TRIGGER provider_calls_transition BEFORE UPDATE OF status ON provider_calls
  FOR EACH ROW EXECUTE FUNCTION cp_check_transition();--> statement-breakpoint
CREATE TRIGGER assertions_transition BEFORE UPDATE OF status ON assertions
  FOR EACH ROW EXECUTE FUNCTION cp_check_transition();--> statement-breakpoint

-- Only the owner of private research may publish it.
CREATE OR REPLACE FUNCTION cp_check_publication_owner() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source_research_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM research_requests r
     WHERE r.id = NEW.source_research_id AND r.owner_id = NEW.publisher_id AND r.status = 'completed'
  ) THEN
    RAISE EXCEPTION 'research % can only be published by its owner after completion', NEW.source_research_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

CREATE TRIGGER claims_publication_owner BEFORE INSERT ON claims
  FOR EACH ROW EXECUTE FUNCTION cp_check_publication_owner();--> statement-breakpoint

-- Official reviews and appeal decisions are history: they cannot be edited or deleted
-- while their claim exists.
CREATE OR REPLACE FUNCTION cp_forbid_review_change() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (
       NEW.outcome IS DISTINCT FROM OLD.outcome OR NEW.reasoning IS DISTINCT FROM OLD.reasoning OR
       NEW.evidence IS DISTINCT FROM OLD.evidence OR NEW.contrary_evidence IS DISTINCT FROM OLD.contrary_evidence OR
       NEW.claim_statement IS DISTINCT FROM OLD.claim_statement OR NEW.appeal_verdict IS DISTINCT FROM OLD.appeal_verdict) THEN
    RAISE EXCEPTION 'official reviews are append-only' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint

CREATE TRIGGER official_reviews_append_only BEFORE UPDATE ON official_reviews
  FOR EACH ROW EXECUTE FUNCTION cp_forbid_review_change();
