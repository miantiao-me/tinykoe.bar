import type { CaptureContext } from "./provider.ts";

export const OPENAI_API_BASE = "https://api.openai.com/v1/";

export function openaiPrompt(context: CaptureContext): string | undefined {
  // CaptureContext.texts runs newest to oldest; reverse so the text right
  // before the cursor comes last as "what came before".
  const text = [...context.texts].reverse().join("\n").trim();
  return text || undefined;
}

export function openaiKeywords(context: CaptureContext): string[] {
  // OpenAI rejects the entire request if any keyword contains <, >, CR or LF.
  return context.hotwords
    .map((word) =>
      word
        .replaceAll(/[<>\r\n]+/g, "")
        .replaceAll(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
}

export function openaiErrorMessage(status: number, bodyText?: string): string {
  switch (status) {
    case 401:
      return "Invalid API key (HTTP 401)";
    case 403:
      return "This key has no access to the model (HTTP 403)";
    case 429:
      return "Rate limited or quota exhausted (HTTP 429)";
    default: {
      const msg = extractOpenAIServerMessage(bodyText);
      if (msg) return `${msg} (HTTP ${status})`;
      return status > 0 ? `Server error (HTTP ${status})` : "Connection failed";
    }
  }
}

function extractOpenAIServerMessage(bodyText?: string): string | undefined {
  if (!bodyText) return undefined;
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: unknown } };
    const message = parsed?.error?.message;
    return typeof message === "string" && message.trim() ? message.trim() : undefined;
  } catch {
    return undefined;
  }
}
