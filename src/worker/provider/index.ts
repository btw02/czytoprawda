import { env } from "@/lib/env";
import { FixtureProvider } from "./fixture";
import { OpenAIProvider } from "./openai";
import { ProviderError, type ResearchProvider } from "./types";

export function createProvider(): ResearchProvider {
  if (env.researchProvider === "fixture") return new FixtureProvider();
  const key = env.openaiApiKey;
  if (!key) throw new ProviderError("definite", "provider_not_configured");
  return new OpenAIProvider(key, env.openaiModel);
}
