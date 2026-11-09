/**
 * OpenAI Responses API provider (baseline: gpt-6.1-sol with hosted web search).
 * - store: false, so the provider does not keep the response for later retrieval;
 * - SDK retries are disabled: a repeated request could be billed twice, so retries are explicit;
 * - output length and tool calls are capped per stage (see research-bounds.ts).
 */
import OpenAI, { APIConnectionError, APIError, APIUserAbortError } from "openai";
import type { Usage } from "@/lib/pricing";
import { STAGE_BOUNDS, type PaidStage } from "@/lib/research-bounds";
import {
  ASSESS_INSTRUCTIONS,
  ASSESS_SCHEMA,
  assessUserText,
  DISCOVER_INSTRUCTIONS,
  DISCOVER_SCHEMA,
  discoverUserText,
  INTERPRET_INSTRUCTIONS,
  INTERPRET_SCHEMA,
  interpretUserText,
} from "./prompts";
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

const REQUEST_TIMEOUT_MS: Record<PaidStage, number> = { interpret: 90_000, discover: 240_000, assess: 180_000 };
const EFFORT: Record<PaidStage, "low" | "medium"> = { interpret: "low", discover: "low", assess: "medium" };

type ResponseLike = {
  id: string;
  status?: string | null;
  output_text: string;
  output: Array<{ type: string; action?: { type?: string; sources?: Array<{ url: string }> } }>;
  usage?: {
    input_tokens: number;
    output_tokens: number;
    input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } | null;
    output_tokens_details?: { reasoning_tokens?: number } | null;
  } | null;
  incomplete_details?: { reason?: string } | null;
};

export function usageOf(r: ResponseLike): Usage {
  const searchCalls = r.output.filter((o) => o.type === "web_search_call").length;
  return {
    inputTokens: r.usage?.input_tokens ?? 0,
    cachedTokens: r.usage?.input_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: r.usage?.input_tokens_details?.cache_write_tokens ?? 0,
    outputTokens: r.usage?.output_tokens ?? 0,
    reasoningTokens: r.usage?.output_tokens_details?.reasoning_tokens ?? 0,
    webSearchCalls: searchCalls,
  };
}

/** Classifies SDK errors: an HTTP error response is definite; lost connections and timeouts are uncertain. */
export function classifyError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof APIUserAbortError) return new ProviderError("uncertain", "aborted");
  if (err instanceof APIConnectionError) return new ProviderError("uncertain", "connection_or_timeout");
  if (err instanceof APIError && typeof err.status === "number") {
    if (err.status === 429) return new ProviderError("definite", "provider_rate_limited");
    if (err.status === 401 || err.status === 403) return new ProviderError("definite", "provider_auth");
    if (err.status === 400 || err.status === 404 || err.status === 422) return new ProviderError("definite", "provider_bad_request");
    return new ProviderError("definite", "provider_error");
  }
  return new ProviderError("uncertain", "unexpected_error");
}

export class OpenAIProvider implements ResearchProvider {
  readonly name = "openai";
  readonly synthetic = false;
  private client: OpenAI;

  constructor(apiKey: string, readonly model: string) {
    this.client = new OpenAI({ apiKey, maxRetries: 0 });
  }

  private async call<T>(stage: PaidStage, instructions: string, input: string, schema: object, signal?: AbortSignal): Promise<{ parsed: T; response: ResponseLike }> {
    const bounds = STAGE_BOUNDS[stage];
    let response: ResponseLike;
    try {
      response = (await this.client.responses.create(
        {
          model: this.model,
          instructions,
          input,
          store: false,
          reasoning: { effort: EFFORT[stage] },
          max_output_tokens: bounds.maxOutputTokens,
          text: { format: { type: "json_schema", name: `${stage}_result`, schema: schema as Record<string, unknown>, strict: true } },
          ...(stage === "discover"
            ? {
                tools: [{ type: "web_search", search_context_size: "medium", user_location: { type: "approximate", country: "PL" } }],
                tool_choice: "required",
                max_tool_calls: bounds.maxToolCalls,
                include: ["web_search_call.action.sources"],
              }
            : {}),
        } as OpenAI.Responses.ResponseCreateParamsNonStreaming,
        { timeout: REQUEST_TIMEOUT_MS[stage], signal },
      )) as unknown as ResponseLike;
    } catch (err) {
      throw classifyError(err);
    }
    const usage = usageOf(response);
    if (response.status && response.status !== "completed") {
      throw new ProviderError("definite", `provider_incomplete:${response.incomplete_details?.reason ?? response.status}`, usage);
    }
    try {
      return { parsed: JSON.parse(response.output_text) as T, response };
    } catch {
      throw new ProviderError("definite", "provider_invalid_json", usage);
    }
  }

  async interpret(i: InterpretInput, signal?: AbortSignal): Promise<ProviderResult<Interpretation>> {
    const { parsed, response } = await this.call<Interpretation>("interpret", INTERPRET_INSTRUCTIONS(i), interpretUserText(i), INTERPRET_SCHEMA, signal);
    return { output: parsed, usage: usageOf(response), responseId: response.id };
  }

  async discover(i: DiscoverInput, signal?: AbortSignal): Promise<ProviderResult<Discovery>> {
    const { parsed, response } = await this.call<Omit<Discovery, "consulted_urls">>("discover", DISCOVER_INSTRUCTIONS(i), discoverUserText(i), DISCOVER_SCHEMA, signal);
    const consulted = new Set<string>();
    for (const item of response.output) {
      if (item.type !== "web_search_call") continue;
      for (const s of item.action?.sources ?? []) if (s.url) consulted.add(s.url);
    }
    return { output: { ...parsed, consulted_urls: [...consulted] }, usage: usageOf(response), responseId: response.id };
  }

  async assess(i: AssessInput, signal?: AbortSignal): Promise<ProviderResult<RawAssessment>> {
    const { parsed, response } = await this.call<RawAssessment>("assess", ASSESS_INSTRUCTIONS(i), assessUserText(i), ASSESS_SCHEMA, signal);
    return { output: parsed, usage: usageOf(response), responseId: response.id };
  }
}
