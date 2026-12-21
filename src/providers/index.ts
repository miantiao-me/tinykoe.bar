import { DoubaoProvider } from "./doubao.ts";
import { GeminiLiveProvider } from "./gemini-live.ts";
import { GeminiTranscribeProvider } from "./gemini-transcribe.ts";
import { OpenAIRealtimeProvider } from "./openai-realtime.ts";
import { OpenAITranscribeProvider } from "./openai-transcribe.ts";
import type { ASRProvider, EngineId, GeminiModel, OpenAIModel, ProviderDeps } from "./provider.ts";

export { DoubaoProvider } from "./doubao.ts";
export { buildAudioFrame, buildFullClientRequest, parseServerMessage } from "./doubao-frame.ts";
export { GeminiLiveProvider } from "./gemini-live.ts";
export { extractGeminiInteractionText, GeminiTranscribeProvider } from "./gemini-transcribe.ts";
export { OpenAIRealtimeProvider } from "./openai-realtime.ts";
export { OpenAITranscribeProvider } from "./openai-transcribe.ts";
export * from "./provider.ts";

export interface ProviderConfig {
  engine: EngineId;
  geminiModel: GeminiModel;
  openaiModel: OpenAIModel;
  apiKey: string;
}

export function createProvider(config: ProviderConfig, deps: ProviderDeps = {}): ASRProvider {
  switch (config.engine) {
    case "gemini":
      return config.geminiModel === "gemini-transcribe-1"
        ? new GeminiTranscribeProvider(config.apiKey, deps)
        : new GeminiLiveProvider(config.apiKey, deps);
    case "doubao":
      return new DoubaoProvider(config.apiKey, deps);
    case "openai":
      return config.openaiModel === "gpt-transcribe"
        ? new OpenAITranscribeProvider(config.apiKey, deps)
        : new OpenAIRealtimeProvider(config.apiKey, deps);
  }
}
