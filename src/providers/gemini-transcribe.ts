import { toBase64 } from "../audio-utils.ts";
import { GEMINI_API_BASE, geminiErrorMessage, geminiVocabulary } from "./gemini-shared.ts";
import type { ProviderDeps } from "./provider.ts";
import { UploadASRProvider, type UploadProviderSpec } from "./upload-provider.ts";

const MODEL = "gemini-transcribe-1";

export function extractGeminiInteractionText(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as {
      status?: unknown;
      steps?: Array<{ type?: unknown; content?: Array<{ type?: unknown; text?: unknown }> }>;
    };
    if (parsed.status !== "completed") return null;
    const steps = Array.isArray(parsed.steps) ? parsed.steps : [];
    const parts: string[] = [];
    for (const step of steps) {
      if (step?.type !== "model_output" || !Array.isArray(step.content)) continue;
      for (const item of step.content) {
        if (item?.type === "text" && typeof item.text === "string") {
          parts.push(item.text);
        }
      }
    }
    return parts.join("");
  } catch {
    return null;
  }
}

const GEMINI_UPLOAD_SPEC: UploadProviderSpec = {
  maxTimeoutMs: 180_000,
  unexpectedResponseMessage: "Unexpected response from Gemini",
  warmUp: (apiKey) => ({
    url: `${GEMINI_API_BASE}models/${MODEL}`,
    headers: { "x-goog-api-key": apiKey },
  }),
  buildRequest: (apiKey, wav, context) => {
    const transcriptionConfig: Record<string, unknown> = { language_codes: [] };
    const vocabulary = geminiVocabulary(context);
    if (vocabulary.length > 0) transcriptionConfig.custom_vocabulary = vocabulary;
    return {
      url: `${GEMINI_API_BASE}interactions`,
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        store: false,
        input: [{ type: "audio", data: toBase64(wav), mime_type: "audio/wav" }],
        generation_config: { transcription_config: transcriptionConfig },
      }),
    };
  },
  formatHttpError: geminiErrorMessage,
  parseText: extractGeminiInteractionText,
};

export class GeminiTranscribeProvider extends UploadASRProvider {
  constructor(apiKey: string, deps: ProviderDeps = {}) {
    super(apiKey, GEMINI_UPLOAD_SPEC, deps);
  }
}
