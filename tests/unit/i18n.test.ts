import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import pl from "../../messages/pl.json";
import { hasMessage, negotiateLocale, translator } from "@/i18n";
import { STAGES } from "@/lib/research-bounds";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

const PLURAL = new Set(["zero", "one", "two", "few", "many", "other"]);
function leaves(tree: unknown, prefix = ""): string[] {
  if (typeof tree === "string") return [prefix];
  const obj = tree as Record<string, unknown>;
  if (Object.keys(obj).length && Object.keys(obj).every((k) => PLURAL.has(k))) return [prefix];
  return Object.entries(obj).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

describe("translations", () => {
  const source = files("src").map((f) => readFileSync(f, "utf8")).join("\n");

  it("every static key used in the code exists in Polish and English", () => {
    const used = new Set([...source.matchAll(/\bt\("([a-zA-Z0-9_.]+)"/g)].map((m) => m[1]!));
    const missing = [...used].flatMap((k) => (["pl", "en"] as const).filter((l) => !hasMessage(l, k)).map((l) => `${l}:${k}`));
    expect(missing).toEqual([]);
  });

  it("Polish and English catalogues have the same keys", () => {
    expect(leaves(en).sort()).toEqual(leaves(pl).sort());
  });

  it("dynamic key families are complete", () => {
    const families: Record<string, readonly string[]> = {
      outcome: ["supported", "contradicted", "misleading", "insufficient", "not_checkable"],
      decision: ["pending", "single_review", "split", "confirmed", "disputed", "reversed"],
      "research.status": ["queued", "interpreting", "needs_clarification", "researching", "retrieving", "assessing", "validating", "completed", "failed", "interrupted", "cancelled"],
      "research.fetch": ["ok", "inaccessible", "blocked", "too_large", "unsupported", "timeout", "error"],
      "research.callStatus": ["started", "succeeded", "failed", "uncertain"],
      "research.kind": ["factual", "opinion", "prediction", "vague", "question_without_claim"],
      topic: ["politics", "economy", "health", "science", "history", "society", "environment", "technology", "law", "international", "sport", "culture", "other"],
      "feed.kind": ["claim_published", "assessment_added", "version_created", "decision_confirmed", "decision_disputed", "appeal_resolved", "correction_published"],
      "official.event": ["review_added", "community_escalation", "appeal_opened", "appeal_review_added", "appeal_upheld", "appeal_overturned", "created_by_appeal"],
      "notifications.kind": ["research_completed", "research_needs_clarification", "research_failed", "claim_new_assessment", "claim_new_version", "claim_decision", "claim_disputed", "claim_appeal_resolved", "claim_correction", "evidence_decided", "comment_reply", "reviewer_invitation", "role_changed", "report_handled", "challenge_closed"],
      "grade.band": ["insufficient_history", "mostly_supported", "mixed", "frequent_inaccuracies"],
      "grade.effect": ["accurate", "inaccurate", "excluded", "paused", "unresolved"],
      conflict: ["published_claim", "asserting_speaker", "added_assertion", "evidence_contributor", "challenge_creator", "original_reviewer", "challenge_voter"],
      "evidence.check": ["pending", "quote_found", "quote_not_found", "inaccessible", "skipped"],
      "assessment.dropped": ["unknown_document", "quote_not_found", "quote_too_long", "duplicate"],
    };
    const missing: string[] = [];
    for (const [prefix, keys] of Object.entries(families)) for (const k of keys) for (const l of ["pl", "en"] as const) if (!hasMessage(l, `${prefix}.${k}`)) missing.push(`${l}:${prefix}.${k}`);
    expect(missing).toEqual([]);
    expect(STAGES.length).toBe(3);
  });

  it("every error code thrown by the server has a message", () => {
    const codes = new Set([...source.matchAll(/(?:new AppError|conflict|invalid|forbidden|notFound)\("([a-z_]+)"/g)].map((m) => m[1]!));
    for (const extra of ["reviewer_only", "admin_only", "owner_only", "unauthorized", "internal_error", "validation_failed"]) codes.add(extra);
    const missing = [...codes].filter((c) => !hasMessage("pl", `errors.${c}`) || !hasMessage("en", `errors.${c}`));
    expect(missing).toEqual([]);
  });

  it("formats Polish plurals and dates correctly", () => {
    const t = translator("pl");
    expect(t("community.participants", { count: 1 })).toBe("1 uczestnik");
    expect(t("community.participants", { count: 3 })).toBe("3 uczestników");
    expect(t("search.claims", { count: 2 })).toBe("2 sprawdzenia");
    expect(t("search.claims", { count: 5 })).toBe("5 sprawdzeń");
    expect(t("search.claims", { count: 22 })).toBe("22 sprawdzenia");
    expect(t("search.claims", { count: 1000 })).toBe(`${new Intl.NumberFormat("pl").format(1000)} sprawdzeń`);
    expect(translator("en")("search.claims", { count: 1 })).toBe("1 check");
  });

  it("negotiates the interface language from Accept-Language", () => {
    expect(negotiateLocale("en-GB,en;q=0.9")).toBe("en");
    expect(negotiateLocale("de-DE,pl;q=0.5")).toBe("pl");
    expect(negotiateLocale(null)).toBe("pl");
  });
});
