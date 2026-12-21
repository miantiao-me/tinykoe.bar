import {
  OPENAI_API_BASE,
  openaiErrorMessage,
  openaiKeywords,
  openaiPrompt,
} from "./openai-shared.ts";
import type { ProviderDeps } from "./provider.ts";
import { UploadASRProvider, type UploadProviderSpec } from "./upload-provider.ts";

const MODEL = "gpt-transcribe";

const OPENAI_UPLOAD_SPEC: UploadProviderSpec = {
  maxTimeoutMs: 90_000,
  minSeconds: 0.1,
  unexpectedResponseMessage: "Unexpected response from OpenAI",
  warmUp: (apiKey) => ({
    url: `${OPENAI_API_BASE}models/${MODEL}`,
    headers: { Authorization: `Bearer ${apiKey}` },
  }),
  buildRequest: (apiKey, wav, context) => {
    const form = new FormData();
    form.append("model", MODEL);
    form.append("response_format", "json");
    const prompt = openaiPrompt(context);
    if (prompt) form.append("prompt", prompt);
    for (const keyword of openaiKeywords(context)) {
      form.append("keywords[]", keyword);
    }
    form.append(
      "file",
      new Blob([wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) as ArrayBuffer], {
        type: "audio/wav",
      }),
      "speech.wav",
    );
    return {
      url: `${OPENAI_API_BASE}audio/transcriptions`,
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    };
  },
  formatHttpError: openaiErrorMessage,
  parseText: (bodyText) => {
    try {
      const parsed = JSON.parse(bodyText) as { text?: unknown };
      return typeof parsed.text === "string" ? parsed.text : null;
    } catch {
      return null;
    }
  },
};

export class OpenAITranscribeProvider extends UploadASRProvider {
  constructor(apiKey: string, deps: ProviderDeps = {}) {
    super(apiKey, OPENAI_UPLOAD_SPEC, deps);
  }
}
