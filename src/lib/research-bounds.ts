/**
 * Hard bounds for each paid research stage. They cap output and tool calls in the provider
 * request and size the conservative cost reservation. Discovery input cannot be capped exactly
 * (search results enter the context), so its bound is an estimate; measured costs are recorded.
 */
import type { Bounds } from "./pricing";

export const STAGES = ["interpret", "discover", "assess"] as const;
export type PaidStage = (typeof STAGES)[number];

export const STAGE_BOUNDS: Record<PaidStage, Bounds> = {
  interpret: { maxInputTokens: 16_000, maxOutputTokens: 4_000, maxToolCalls: 0 },
  discover: { maxInputTokens: 150_000, maxOutputTokens: 8_000, maxToolCalls: 4 },
  assess: { maxInputTokens: 40_000, maxOutputTokens: 12_000, maxToolCalls: 0 },
};

export const LIMITS = {
  articleChars: 24_000,
  documentChars: 10_000,
  totalDocumentChars: 80_000,
  fetchBytesHtml: 3 * 1024 * 1024,
  fetchBytesPdf: 8 * 1024 * 1024,
  fetchTimeoutMs: 15_000,
  maxRedirects: 4,
  storedTextChars: 200_000,
  pdfPages: 40,
};
