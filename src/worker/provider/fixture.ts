/**
 * Deterministic SYNTHETIC provider for automated tests and demonstrations of software behaviour.
 * It makes no network requests and costs nothing. Every result it produces is stored with
 * synthetic=true and labelled as synthetic in the interface; it never represents real research.
 *
 * Trigger words in the claim select behaviours used by tests:
 *   "wczoraj"            -> asks for clarification (until answered)
 *   "najlepsz"/"uważam"  -> opinion, not fact-checkable
 *   "awaria-dostawcy"    -> definite provider failure during discovery
 *   "zawieszenie"        -> uncertain outcome (simulated lost connection) during assessment
 *   "brak-dowodow"       -> no sources found (insufficient evidence)
 *   "powolny-dostawca"   -> discovery takes 25 s (to test worker crashes during a paid call)
 *   "falsz"/"fałsz"      -> contradicted
 *   "angielski"          -> the main source is in English and quotations carry a Polish translation
 */
import { foldDiacritics } from "@/lib/text";
import {
  ProviderError,
  type AssessInput,
  type DiscoverInput,
  type Discovery,
  type Interpretation,
  type InterpretInput,
  type ProviderResult,
  type RawAssessment,
  type ResearchProvider,
} from "./types";

const ZERO = { inputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 0, reasoningTokens: 0, webSearchCalls: 0 };
const has = (text: string, ...words: string[]) => words.some((w) => foldDiacritics(text.toLowerCase()).includes(foldDiacritics(w)));
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url").toString("utf8");

export function fixtureDocText(claim: string, n: number): string {
  const body = claim.replace(/[.?!]+$/, "");
  if (n === 3) return `Materiał kontekstowy (DANE SYNTETYCZNE). Zestawienie tła dla sprawdzanej informacji. Dane historyczne bywają aktualizowane, dlatego warto sprawdzić datę publikacji. Ten dokument nie rozstrzyga sprawy samodzielnie.`;
  if (has(claim, "angielski")) {
    return `Synthetic test report (SYNTHETIC DATA) prepared only for software testing. According to the source data: ${body}. Further paragraphs describe the methodology in detail.`;
  }
  const verdict = has(claim, "falsz") ? `Nieprawdą jest, że ${body.charAt(0).toLowerCase()}${body.slice(1)}.` : `Według danych źródłowych: ${body}.`;
  return `Raport testowy (DANE SYNTETYCZNE) przygotowany wyłącznie do testów oprogramowania. ${verdict} Szczegóły: dokument zawiera polskie znaki – zażółć gęślą jaźń – oraz długie akapity, aby sprawdzić czytelność.`;
}

export class FixtureProvider implements ResearchProvider {
  readonly name = "fixture";
  readonly model: string = "fixture";
  readonly synthetic = true;

  async interpret(i: InterpretInput): Promise<ProviderResult<Interpretation>> {
    const text = i.article ? `${i.article.title ?? ""} ${i.article.text.slice(0, 200)}` : i.text;
    const base: Interpretation = {
      kind: "factual",
      checkable: true,
      claim: (i.clarificationAnswer ? `${text.replace(/[?.]+$/, "")} (${i.clarificationAnswer})` : text.replace(/^czy (to prawda, że )?/i, "").replace(/\?$/, "")).trim(),
      input_language: "pl",
      time_period: "",
      needs_clarification: false,
      clarification_question: "",
      clarification_options: [],
      explicit_assertion: { present: false, speaker: "", quote: "" },
      not_checkable_reason: "",
      topic: "other",
      other_claims_in_article: i.article ? ["Inne twierdzenie z artykułu (syntetyczne), którego nie sprawdzano."] : [],
    };
    if (has(text, "najlepsz", "uwazam")) {
      return { output: { ...base, kind: "opinion", checkable: false, not_checkable_reason: "To ocena lub opinia, a nie twierdzenie o faktach (wynik syntetyczny)." }, usage: ZERO };
    }
    if (has(text, "wczoraj") && !i.clarificationAnswer) {
      return {
        output: { ...base, needs_clarification: true, clarification_question: "O który dzień chodzi? (pytanie syntetyczne)", clarification_options: ["8 listopada 2026", "Inny dzień"] },
        usage: ZERO,
      };
    }
    return { output: base, usage: ZERO };
  }

  async discover(i: DiscoverInput, signal?: AbortSignal): Promise<ProviderResult<Discovery>> {
    if (has(i.claim, "awaria-dostawcy")) throw new ProviderError("definite", "provider_error");
    if (has(i.claim, "powolny-dostawca")) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 25_000);
        signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new ProviderError("uncertain", "aborted"));
        });
      });
    }
    if (has(i.claim, "brak-dowodow")) return { output: { sources: [], search_notes: "Nie znaleziono źródeł (syntetyczne).", consulted_urls: [] }, usage: ZERO };
    const c = b64(i.claim);
    const sources = [1, 2, 3].map((n) => ({
      url: `fixture://czytoprawda.test/doc/${n}?c=${c}`,
      title: n === 2 ? "Przedruk raportu testowego (syntetyczny)" : n === 3 ? "Materiał kontekstowy (syntetyczny)" : "Raport testowy (syntetyczny)",
      publisher: n === 2 ? "Syntetyczny Agregator" : "Syntetyczne Źródło",
      published: "2026-01-15",
      language: "pl",
      stance: (n === 3 ? "context" : has(i.claim, "falsz") ? "contradicts" : "supports") as "supports" | "contradicts" | "context",
      why_relevant: "Dokument syntetyczny do testów.",
    }));
    return { output: { sources, search_notes: "Wyniki syntetyczne.", consulted_urls: sources.map((s) => s.url) }, usage: ZERO };
  }

  async assess(i: AssessInput): Promise<ProviderResult<RawAssessment>> {
    if (has(i.claim, "zawieszenie")) throw new ProviderError("uncertain", "connection_or_timeout");
    const contradicted = has(i.claim, "falsz");
    if (i.documents.length === 0) {
      return {
        output: { outcome: "insufficient", summary: "Nie znaleziono dokumentów, które pozwalają rozstrzygnąć twierdzenie (wynik syntetyczny).", reasoning: "Brak dostępnych dowodów nie oznacza, że twierdzenie jest fałszywe.", limitations: ["Brak dostępnych źródeł."], conflicts: "", citations: [] },
        usage: ZERO,
      };
    }
    const d1 = i.documents.find((d) => d.ref === "D1")!;
    const sentence = d1.text.split(/(?<=\.)\s+/).find((s) => s.startsWith("Według") || s.startsWith("Nieprawdą") || s.startsWith("According")) ?? d1.text.slice(0, 120);
    const translation = sentence.startsWith("According") ? `Według danych źródłowych: ${i.claim.replace(/[.?!]+$/, "")}.` : "";
    const citations: RawAssessment["citations"] = [
      { doc: "D1", quote: sentence, stance: contradicted ? "contradicts" : "supports", translation, note: "Źródło syntetyczne." },
      // The syndicated copy cites the same text; validation must count it once.
      ...(i.documents.some((d) => d.ref === "D2") ? [{ doc: "D2", quote: sentence, stance: (contradicted ? "contradicts" : "supports") as "contradicts" | "supports", translation, note: "Przedruk." }] : []),
      // A deliberately invented quotation: validation must drop it.
      { doc: "D1", quote: "To zdanie nie występuje w żadnym dokumencie i musi zostać odrzucone.", stance: "supports", translation: "", note: "Zmyślony cytat (test walidacji)." },
    ];
    return {
      output: {
        outcome: contradicted ? "contradicted" : "supported",
        summary: contradicted ? "Dokumenty syntetyczne przeczą twierdzeniu." : "Dokumenty syntetyczne potwierdzają twierdzenie.",
        reasoning: "To jest wynik syntetyczny dostawcy testowego. Nie opisuje rzeczywistości.",
        limitations: ["Wynik syntetyczny – tylko do testów oprogramowania."],
        conflicts: "",
        citations,
      },
      usage: ZERO,
    };
  }

  fixtureDocument(url: string) {
    const m = /^fixture:\/\/czytoprawda\.test\/doc\/(\d)\?c=([\w-]+)$/.exec(url);
    if (!m) return null;
    const n = Number(m[1]);
    const claim = unb64(m[2]!);
    return {
      title: n === 2 ? "Przedruk raportu testowego (syntetyczny)" : n === 3 ? "Materiał kontekstowy (syntetyczny)" : "Raport testowy (syntetyczny)",
      siteName: n === 2 ? "Syntetyczny Agregator" : "Syntetyczne Źródło",
      language: n !== 3 && has(claim, "angielski") ? "en" : "pl",
      // Document 2 is a syndicated copy of document 1.
      text: fixtureDocText(claim, n === 2 ? 1 : n),
      publishedAt: "2026-01-15T00:00:00Z",
    };
  }
}
