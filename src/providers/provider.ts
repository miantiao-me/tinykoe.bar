export type EngineId = "gemini" | "doubao" | "openai";
export type GeminiModel = "gemini-transcribe-live-1" | "gemini-transcribe-1";
export type OpenAIModel = "gpt-live-transcribe" | "gpt-transcribe";
export type DoubaoPlan = "agent-plan" | "pay-as-you-go";

export type ASREvent =
  | { type: "interim"; text: string }
  | { type: "definite"; text: string }
  | { type: "final"; text: string }
  | { type: "closed" }
  | { type: "error"; message: string };

export interface CaptureContext {
  /** Text around cursor, newest to oldest. */
  texts: string[];
  /** Base64 data URL (data:image/jpeg;base64,...) of the active window, if any. */
  imageDataURL?: string;
  /** Hotwords preferred by the user. */
  hotwords: string[];
}

export function emptyContext(hotwords: string[] = []): CaptureContext {
  return { texts: [], hotwords };
}

export function isContextEmpty(context: CaptureContext): boolean {
  return context.texts.length === 0 && !context.imageDataURL && context.hotwords.length === 0;
}

export function detectDoubaoPlan(apiKey: string): DoubaoPlan {
  return apiKey.trim().toLowerCase().startsWith("ark-") ? "agent-plan" : "pay-as-you-go";
}

export function engineSupportsWindowContext(engine: EngineId): boolean {
  return engine === "doubao" || engine === "openai";
}

export function engineSupportsScreenshot(engine: EngineId): boolean {
  return engine === "doubao";
}

export function engineStreamsLive(
  engine: EngineId,
  geminiModel: GeminiModel,
  openaiModel: OpenAIModel,
): boolean {
  if (engine === "doubao") return true;
  if (engine === "gemini") return geminiModel === "gemini-transcribe-live-1";
  return openaiModel === "gpt-live-transcribe";
}

export interface ProviderDeps {
  WebSocket?: MetrixWebSocketConstructor;
  fetch?: typeof globalThis.fetch;
}

export interface ASRProvider {
  readonly sampleRate: number;
  readonly streamsLive: boolean;
  onEvent: ((event: ASREvent) => void) | null;
  connect(context: CaptureContext): Promise<void>;
  sendAudio(pcm: Uint8Array): void;
  finishInput(): void;
  close(): void;
  finishTimeoutMs(audioSeconds: number): number;
}

export function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function fetchNoRedirect(
  fetchFn: typeof globalThis.fetch,
  url: string,
  init: RequestInit,
): Promise<{ status: number; bodyText: string } | { redirectStatus: number }> {
  const res = await fetchFn(url, { ...init, redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    await res.body?.cancel();
    return { redirectStatus: res.status };
  }
  return { status: res.status, bodyText: await res.text() };
}

export function warmUpEndpoint(
  fetchFn: typeof globalThis.fetch,
  url: string,
  headers: Record<string, string>,
): AbortController {
  const controller = new AbortController();
  void fetchFn(url, {
    headers,
    redirect: "manual",
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
  })
    .then((res) => res.body?.cancel())
    .catch(() => {});
  return controller;
}

export async function verifyProvider(provider: ASRProvider, timeoutMs = 10_000): Promise<void> {
  let settled = false;
  let resolveGate!: (event: ASREvent | null) => void;
  const gate = new Promise<ASREvent | null>((resolve) => {
    resolveGate = resolve;
  });
  const finish = (event: ASREvent | null) => {
    if (settled) return;
    settled = true;
    resolveGate(event);
  };
  const timer = setTimeout(() => finish(null), timeoutMs);
  provider.onEvent = (event) => {
    if (event.type === "final" || event.type === "closed" || event.type === "error") {
      finish(event);
    }
  };
  try {
    await provider.connect(emptyContext());
    const frames = Math.floor(provider.sampleRate / 5);
    provider.sendAudio(new Uint8Array(frames * 2));
    provider.finishInput();
    const outcome = await gate;
    if (outcome === null) {
      throw new Error("Timed out waiting for server response");
    }
    if (outcome.type === "error") {
      throw new Error(outcome.message);
    }
  } finally {
    clearTimeout(timer);
    provider.onEvent = null;
    provider.close();
  }
}
