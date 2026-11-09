import { describe, expect, it } from "vitest";
import { extractUrls, findQuote, hammingDistance, independenceGroups, normalizeInput, normalizeUrl, sanitizeDisplayText, simhash } from "@/lib/text";
import { validateAssessment, type ValidationDoc } from "@/worker/validate";
import type { RawAssessment } from "@/worker/provider/types";

describe("text normalisation", () => {
  it("folds Polish diacritics, case and punctuation for duplicate detection", () => {
    expect(normalizeInput("  Łódź — ŻÓŁTA gęś!  ")).toBe("lodz zolta ges");
    expect(normalizeInput("Czy to prawda, że „Kraków” był stolicą?")).toBe("czy to prawda ze krakow byl stolica");
  });

  it("removes bidirectional overrides and control characters from displayed text", () => {
    expect(sanitizeDisplayText("abc\u202Edef\u0007")).toBe("abcdef");
  });

  it("canonicalises URLs: tracking parameters, www, trailing slash, scheme", () => {
    expect(normalizeUrl("https://www.Example.org/a/?utm_source=x&b=2&a=1#top")).toBe("example.org/a?a=1&b=2");
    expect(normalizeUrl("http://example.org/a")).toBe(normalizeUrl("https://example.org/a/"));
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeUrl("not a url")).toBeNull();
  });

  it("extracts cited URLs from comments", () => {
    expect(extractUrls("Zob. https://gus.gov.pl/x, oraz https://isap.sejm.gov.pl/y.")).toEqual(["https://gus.gov.pl/x", "https://isap.sejm.gov.pl/y"]);
  });
});

describe("quote matching", () => {
  const doc = "Według GUS w 2024 r.  ludność Polski wyniosła\n37,6 mln osób. Dane „wstępne” — do aktualizacji.";
  it("matches exact text despite whitespace, quote-mark and dash differences", () => {
    const m = findQuote(doc, "ludność Polski wyniosła 37,6 mln osób.");
    expect(m).not.toBeNull();
    expect(doc.slice(m!.start, m!.end)).toBe("ludność Polski wyniosła\n37,6 mln osób.");
    expect(findQuote(doc, 'Dane "wstępne" - do aktualizacji.')).not.toBeNull();
  });
  it("rejects altered or invented quotations", () => {
    expect(findQuote(doc, "ludność Polski wyniosła 38 mln osób.")).toBeNull();
    expect(findQuote(doc, "To zdanie nie występuje w dokumencie.")).toBeNull();
    expect(findQuote(doc, "GUS")).toBeNull(); // too short to be meaningful
  });
});

describe("near-duplicate detection", () => {
  const base = "Polska Agencja Prasowa podała, że rząd przyjął projekt ustawy o ochronie ludności. Projekt trafi teraz do Sejmu, gdzie odbędzie się pierwsze czytanie w przyszłym tygodniu. Minister zapowiedział konsultacje z samorządami.";
  it("groups syndicated copies but not unrelated texts", () => {
    const copy = `${base} Źródło: PAP.`;
    const other = "Narodowy Bank Polski pozostawił stopy procentowe bez zmian. Prezes banku zapowiedział konferencję prasową i omówił perspektywy inflacji w kolejnych kwartałach roku.";
    expect(hammingDistance(simhash(base), simhash(copy))).toBeLessThanOrEqual(6);
    expect(hammingDistance(simhash(base), simhash(other))).toBeGreaterThan(6);
    const groups = independenceGroups([
      { id: "a", normalizedUrl: "pap.pl/1", contentHash: "h1", simhash: simhash(base) },
      { id: "b", normalizedUrl: "portal.pl/2", contentHash: "h2", simhash: simhash(copy) },
      { id: "c", normalizedUrl: "nbp.pl/3", contentHash: "h3", simhash: simhash(other) },
    ]);
    expect(groups.get("a")).toBe(groups.get("b"));
    expect(groups.get("c")).not.toBe(groups.get("a"));
  });
});

describe("assessment validation", () => {
  const docs: ValidationDoc[] = [
    { ref: "D1", documentId: "doc1", text: "Mikołaj Kopernik urodził się 19 lutego 1473 roku w Toruniu. Studiował w Krakowie.", independenceGroup: "g1", language: "pl" },
    { ref: "D2", documentId: "doc2", text: "Nicolaus Copernicus was born on 19 February 1473 in Toruń, Royal Prussia.", independenceGroup: "g2", language: "en" },
  ];
  const base: RawAssessment = { outcome: "supported", summary: "Potwierdzone.", reasoning: "Źródła są zgodne.", limitations: [], conflicts: "", citations: [] };

  it("keeps valid quotations, labels translations and counts independent sources", () => {
    const v = validateAssessment({ ...base, citations: [
      { doc: "D1", quote: "Mikołaj Kopernik urodził się 19 lutego 1473 roku w Toruniu.", stance: "supports", translation: "", note: "" },
      { doc: "D2", quote: "Nicolaus Copernicus was born on 19 February 1473 in Toruń", stance: "supports", translation: "Mikołaj Kopernik urodził się 19 lutego 1473 r. w Toruniu", note: "" },
    ] }, docs, "pl");
    expect(v.outcome).toBe("supported");
    expect(v.citations).toHaveLength(2);
    expect(v.citations[1]!.translation).toContain("Toruniu");
    expect(v.citations[0]!.translation).toBeNull();
    expect(v.report.independentSupporting).toBe(2);
    expect(v.report.dropped).toEqual([]);
  });

  it("drops invented quotations and unknown documents, and downgrades unsupported outcomes", () => {
    const v = validateAssessment({ ...base, citations: [
      { doc: "D1", quote: "Kopernik urodził się w Krakowie w 1473 roku.", stance: "supports", translation: "", note: "" },
      { doc: "D9", quote: "Mikołaj Kopernik urodził się 19 lutego 1473 roku w Toruniu.", stance: "supports", translation: "", note: "" },
    ] }, docs, "pl");
    expect(v.outcome).toBe("insufficient");
    expect(v.report.outcomeChangedFrom).toBe("supported");
    expect(v.citations).toHaveLength(0);
    expect(v.report.dropped.map((d) => d.reason).sort()).toEqual(["quote_not_found", "unknown_document"]);
    expect(v.limitations[0]).toMatch(/za mało dowodów/);
  });

  it("does not let copies of one source count as independent support", () => {
    const copies: ValidationDoc[] = [
      { ...docs[0]!, ref: "D1", documentId: "x1", independenceGroup: "same" },
      { ...docs[0]!, ref: "D2", documentId: "x2", independenceGroup: "same" },
    ];
    const q = "Mikołaj Kopernik urodził się 19 lutego 1473 roku w Toruniu.";
    const v = validateAssessment({ ...base, citations: [{ doc: "D1", quote: q, stance: "supports", translation: "", note: "" }, { doc: "D2", quote: q, stance: "supports", translation: "", note: "" }] }, copies, "pl");
    expect(v.report.independentSupporting).toBe(1);
    expect(v.report.rules).toContain("single_independent_source");
  });

  it("rejects structurally invalid assessments", () => {
    expect(() => validateAssessment({ ...base, summary: "" }, docs, "pl")).toThrow();
    expect(() => validateAssessment({ ...base, outcome: "true" as never }, docs, "pl")).toThrow();
  });

  it("allows insufficient-evidence and not-checkable results without citations", () => {
    expect(validateAssessment({ ...base, outcome: "insufficient" }, docs, "pl").outcome).toBe("insufficient");
    expect(validateAssessment({ ...base, outcome: "not_checkable" }, docs, "pl").outcome).toBe("not_checkable");
  });
});
