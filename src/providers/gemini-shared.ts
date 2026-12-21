import type { CaptureContext } from "./provider.ts";

export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/";
const MAX_VOCABULARY = 1_000;

export function geminiVocabulary(context: CaptureContext): string[] {
  return context.hotwords
    .map((word) => word.trim())
    .filter(Boolean)
    .slice(0, MAX_VOCABULARY);
}

export function geminiErrorMessage(status: number, bodyText?: string): string {
  const server = parseGeminiError(bodyText);
  // Google answers an invalid key with HTTP 400 and reason API_KEY_INVALID.
  if (server?.reason === "API_KEY_INVALID" || status === 401) {
    return `Invalid API key (HTTP ${status || 401})`;
  }
  switch (status) {
    case 403:
      return "This key has no access to the model (HTTP 403)";
    case 429:
      return "Rate limited or quota exhausted (HTTP 429)";
    default:
      if (server?.message) return `${server.message} (HTTP ${status})`;
      return status > 0 ? `Server error (HTTP ${status})` : "Connection failed";
  }
}

function parseGeminiError(bodyText?: string): { message?: string; reason?: string } | null {
  if (!bodyText) return null;
  try {
    const parsed: unknown = JSON.parse(bodyText);
    const root = Array.isArray(parsed) ? parsed[0] : parsed;
    const error = (root as { error?: { message?: unknown; details?: unknown[] } })?.error;
    if (!error || typeof error !== "object") return null;
    const details = Array.isArray(error.details) ? error.details : [];
    let reason: string | undefined;
    for (const item of details) {
      const value = (item as { reason?: unknown })?.reason;
      if (typeof value === "string" && value) {
        reason = value;
        break;
      }
    }
    const message =
      typeof error.message === "string" && error.message.trim() ? error.message.trim() : undefined;
    return { message, reason };
  } catch {
    return null;
  }
}
