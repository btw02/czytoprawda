/**
 * Published prices used for reservations and measured-cost estimates. Checked on 2026-11-09 at
 * https://developers.openai.com/api/docs/pricing and the gpt-6.1-sol model page. Billed amounts
 * in the provider dashboard are authoritative; these figures are estimates from reported usage.
 */
export type ModelPricing = {
  inputPerM: number;
  cachedInputPerM: number;
  cacheWritePerM: number;
  /** Highest per-token input price (cache writes); used only for conservative reservations. */
  maxInputPerM: number;
  outputPerM: number;
  webSearchPerCall: number;
};

export const PRICING: Record<string, ModelPricing> = {
  "gpt-6.1-sol": { inputPerM: 2, cachedInputPerM: 0.1, cacheWritePerM: 2.5, maxInputPerM: 2.5, outputPerM: 10, webSearchPerCall: 0.01 },
  // Deterministic synthetic provider used by automated tests; it makes no paid requests.
  fixture: { inputPerM: 0, cachedInputPerM: 0, cacheWritePerM: 0, maxInputPerM: 0, outputPerM: 0, webSearchPerCall: 0 },
};

export type Usage = {
  inputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  webSearchCalls: number;
};

export type Bounds = { maxInputTokens: number; maxOutputTokens: number; maxToolCalls: number };

export function pricingFor(model: string): ModelPricing | null {
  return PRICING[model] ?? null;
}

export function usageCost(p: ModelPricing, u: Usage): number {
  const plain = Math.max(0, u.inputTokens - u.cachedTokens - u.cacheWriteTokens);
  const cost =
    (plain * p.inputPerM +
      u.cachedTokens * p.cachedInputPerM +
      u.cacheWriteTokens * p.cacheWritePerM +
      u.outputTokens * p.outputPerM) /
      1_000_000 +
    u.webSearchCalls * p.webSearchPerCall;
  return round6(cost);
}

export function maxCost(p: ModelPricing, b: Bounds): number {
  return round6((b.maxInputTokens * p.maxInputPerM + b.maxOutputTokens * p.outputPerM) / 1_000_000 + b.maxToolCalls * p.webSearchPerCall);
}

export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
