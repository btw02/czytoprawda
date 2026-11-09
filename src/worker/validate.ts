/**
 * Validation of a model assessment before anyone sees it (PLAN.md "AI baseline and pipeline").
 * Structural validation cannot prove the interpretation is right; it guarantees that every shown
 * quotation exists in a retrieved document and that the outcome is backed by valid citations.
 */
import { translator, type Locale } from "@/i18n";
import { findQuote } from "@/lib/text";
import type { Outcome, RawAssessment } from "./provider/types";

export type ValidationDoc = { ref: string; documentId: string; text: string; independenceGroup: string; language: string | null };

export type ValidCitation = {
  documentId: string;
  quote: string;
  quoteStart: number;
  quoteEnd: number;
  stance: "supports" | "contradicts" | "context";
  independenceGroup: string;
  translation: string | null;
  translationLang: string | null;
  note: string | null;
};

export type ValidationReport = {
  checkedCitations: number;
  dropped: { doc: string; quote: string; reason: "unknown_document" | "quote_not_found" | "quote_too_long" | "duplicate" }[];
  independentSupporting: number;
  independentContradicting: number;
  outcomeChangedFrom: Outcome | null;
  rules: string[];
};

export type Validated = {
  outcome: Outcome;
  summary: string;
  reasoning: string;
  limitations: string[];
  conflicts: string | null;
  citations: ValidCitation[];
  report: ValidationReport;
};

export class InvalidAssessment extends Error {}

const OUTCOMES: Outcome[] = ["supported", "contradicted", "misleading", "insufficient", "not_checkable"];

export function validateAssessment(raw: RawAssessment, docs: ValidationDoc[], locale: Locale): Validated {
  const t = translator(locale);
  if (!raw || !OUTCOMES.includes(raw.outcome)) throw new InvalidAssessment("invalid_outcome");
  if (!raw.summary?.trim() || !raw.reasoning?.trim()) throw new InvalidAssessment("missing_explanation");
  if (!Array.isArray(raw.citations) || !Array.isArray(raw.limitations)) throw new InvalidAssessment("invalid_structure");

  const byRef = new Map(docs.map((d) => [d.ref, d]));
  const report: ValidationReport = { checkedCitations: raw.citations.length, dropped: [], independentSupporting: 0, independentContradicting: 0, outcomeChangedFrom: null, rules: [] };
  const citations: ValidCitation[] = [];
  const seen = new Set<string>();

  for (const c of raw.citations) {
    const doc = byRef.get(c.doc);
    const short = String(c.quote ?? "").slice(0, 160);
    if (!doc) {
      report.dropped.push({ doc: c.doc, quote: short, reason: "unknown_document" });
      continue;
    }
    if (String(c.quote ?? "").length > 600) {
      report.dropped.push({ doc: c.doc, quote: short, reason: "quote_too_long" });
      continue;
    }
    const match = findQuote(doc.text, String(c.quote ?? ""));
    if (!match) {
      report.dropped.push({ doc: c.doc, quote: short, reason: "quote_not_found" });
      continue;
    }
    const key = `${doc.documentId}:${match.start}:${c.stance}`;
    if (seen.has(key)) {
      report.dropped.push({ doc: c.doc, quote: short, reason: "duplicate" });
      continue;
    }
    seen.add(key);
    const needsTranslation = doc.language !== null && doc.language !== locale && c.translation?.trim();
    citations.push({
      documentId: doc.documentId,
      quote: match.exact,
      quoteStart: match.start,
      quoteEnd: match.end,
      stance: c.stance,
      independenceGroup: doc.independenceGroup,
      translation: needsTranslation ? c.translation.trim() : null,
      translationLang: needsTranslation ? locale : null,
      note: c.note?.trim() || null,
    });
  }

  const groups = (stance: ValidCitation["stance"]) => new Set(citations.filter((c) => c.stance === stance).map((c) => c.independenceGroup)).size;
  report.independentSupporting = groups("supports");
  report.independentContradicting = groups("contradicts");

  let outcome = raw.outcome;
  const limitations = raw.limitations.map((l) => l.trim()).filter(Boolean);
  const unsupported =
    (outcome === "supported" && report.independentSupporting === 0) ||
    (outcome === "contradicted" && report.independentContradicting === 0) ||
    (outcome === "misleading" && citations.length === 0);
  if (unsupported) {
    report.outcomeChangedFrom = outcome;
    outcome = "insufficient";
    report.rules.push("downgraded_without_valid_citations");
    limitations.unshift(t("validation.downgraded"));
  }
  if ((outcome === "supported" && report.independentSupporting === 1) || (outcome === "contradicted" && report.independentContradicting === 1)) {
    report.rules.push("single_independent_source");
    limitations.push(t("validation.singleSource"));
  }
  if (report.independentSupporting > 0 && report.independentContradicting > 0 && !raw.conflicts?.trim()) {
    report.rules.push("conflict_not_explained");
    limitations.push(t("validation.conflictPresent"));
  }
  if (report.dropped.some((d) => d.reason === "quote_not_found" || d.reason === "unknown_document")) {
    report.rules.push("invalid_citations_removed");
    limitations.push(t("validation.citationsRemoved", { count: report.dropped.filter((d) => d.reason !== "duplicate").length }));
  }

  return {
    outcome,
    summary: raw.summary.trim(),
    reasoning: raw.reasoning.trim(),
    limitations,
    conflicts: raw.conflicts?.trim() || null,
    citations,
    report,
  };
}
