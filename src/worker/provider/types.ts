import type { Usage } from "@/lib/pricing";
import type { PaidStage } from "@/lib/research-bounds";

export const TOPICS = ["politics", "economy", "health", "science", "history", "society", "environment", "technology", "law", "international", "sport", "culture", "other"] as const;
export type Topic = (typeof TOPICS)[number];
export type Outcome = "supported" | "contradicted" | "misleading" | "insufficient" | "not_checkable";

export type Interpretation = {
  kind: "factual" | "opinion" | "prediction" | "vague" | "question_without_claim";
  checkable: boolean;
  claim: string;
  input_language: string;
  time_period: string;
  needs_clarification: boolean;
  clarification_question: string;
  clarification_options: string[];
  explicit_assertion: { present: boolean; speaker: string; quote: string };
  not_checkable_reason: string;
  topic: Topic;
  other_claims_in_article: string[];
};

export type DiscoveredSource = {
  url: string;
  title: string;
  publisher: string;
  published: string;
  language: string;
  stance: "supports" | "contradicts" | "context" | "unclear";
  why_relevant: string;
};

export type Discovery = { sources: DiscoveredSource[]; search_notes: string; consulted_urls: string[] };

export type RawCitation = { doc: string; quote: string; stance: "supports" | "contradicts" | "context"; translation: string; note: string };

export type RawAssessment = {
  outcome: Outcome;
  summary: string;
  reasoning: string;
  limitations: string[];
  conflicts: string;
  citations: RawCitation[];
};

export type PromptDocument = { ref: string; url: string; title: string | null; publisher: string | null; publishedAt: string | null; retrievedAt: string; language: string | null; text: string };

export type InterpretInput = { kind: "question" | "statement" | "url"; text: string; article: { url: string; title: string | null; text: string } | null; clarificationAnswer: string | null; previousQuestion: string | null; locale: "pl" | "en"; today: string };
export type DiscoverInput = { claim: string; timePeriod: string; locale: "pl" | "en"; today: string };
export type AssessInput = { claim: string; timePeriod: string; locale: "pl" | "en"; today: string; documents: PromptDocument[]; unavailable: { url: string; reason: string }[] };

export type ProviderResult<T> = { output: T; usage: Usage; responseId?: string };

/** "definite": the provider answered with an error, so nothing was produced. "uncertain": the outcome is unknown. */
export class ProviderError extends Error {
  constructor(public readonly certainty: "definite" | "uncertain", public readonly code: string, public readonly usage?: Usage) {
    super(code);
  }
}

export interface ResearchProvider {
  readonly name: string;
  readonly model: string;
  readonly synthetic: boolean;
  interpret(input: InterpretInput, signal?: AbortSignal): Promise<ProviderResult<Interpretation>>;
  discover(input: DiscoverInput, signal?: AbortSignal): Promise<ProviderResult<Discovery>>;
  assess(input: AssessInput, signal?: AbortSignal): Promise<ProviderResult<RawAssessment>>;
  /** Documents the provider supplies itself (fixture provider only); real providers return null. */
  fixtureDocument?(url: string): { title: string; siteName: string; language: string; text: string; publishedAt: string } | null;
}

export type StageName = PaidStage;
