import { toBase64 } from "../audio-utils.ts";
import { geminiVocabulary } from "./gemini-shared.ts";
import type { ASREvent, ASRProvider, CaptureContext, ProviderDeps } from "./provider.ts";
import {
  AudioPacer,
  connectWebSocket,
  decodeMessageText,
  safeCloseSocket,
  sendJsonMessage,
  type StreamPhase,
} from "./ws-stream.ts";

const ENDPOINT =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
const MODEL = "gemini-transcribe-live-1";
const PACKET_BYTES = 3_200; // 100 ms of 16 kHz Int16 mono PCM
const EMPTY_GRACE_MS = 500;

function closeErrorMessage(code: number, reason: string): string | null {
  if (code === 1000) return null;
  if (/api key not valid/i.test(reason)) return "Invalid API key";
  return reason || `Connection closed (${code})`;
}

export class GeminiLiveProvider implements ASRProvider {
  readonly sampleRate = 16_000;
  readonly streamsLive = true;
  onEvent: ((event: ASREvent) => void) | null = null;

  private readonly apiKey: string;
  private readonly WS: MetrixWebSocketConstructor;
  private readonly pacer = new AudioPacer(PACKET_BYTES);
  private ws: WebSocket | null = null;
  private phase: StreamPhase = "idle";
  private finalText = "";
  private interimText = "";
  private graceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(apiKey: string, deps: ProviderDeps = {}) {
    this.apiKey = apiKey.trim();
    this.WS = deps.WebSocket ?? (globalThis.WebSocket as unknown as MetrixWebSocketConstructor);
  }

  finishTimeoutMs(): number {
    return 8_000;
  }

  async connect(context: CaptureContext): Promise<void> {
    if (!this.apiKey) throw new Error("Missing API key");
    this.pacer.clear();
    this.phase = "connecting";
    this.finalText = "";
    this.interimText = "";
    this.clearGrace();

    const ws = new this.WS(ENDPOINT, {
      headers: { "x-goog-api-key": this.apiKey },
    });
    this.ws = ws;

    await connectWebSocket({
      ws,
      timeoutMessage: "Gemini did not answer in time",
      resolveOnOpen: false,
      isClosed: () => this.phase === "closed",
      onAbort: () => this.close(),
      onOpen: () => {
        ws.send(JSON.stringify(this.setupMessage(context)));
      },
      onMessage: (data, settle) => {
        const text = decodeMessageText(data);
        if (text !== null) this.handleMessage(text, settle);
      },
      formatHandshakeError: (status, reason) => {
        if (status === 401 || status === 400) return `Invalid API key (HTTP ${status})`;
        if (status > 0) return `Server error (HTTP ${status})`;
        if (/api key not valid/i.test(reason)) return "Invalid API key";
        return reason && reason !== "Connection closed"
          ? reason
          : "Connection closed before setup completed";
      },
      onPostOpenClose: (code, reason) => {
        if (code === 1000) this.onEvent?.({ type: "closed" });
        else {
          this.onEvent?.({
            type: "error",
            message: closeErrorMessage(code, reason) ?? "Connection closed",
          });
        }
      },
    });

    if (this.phase === "connecting") {
      this.phase = "streaming";
      this.send({ realtimeInput: { activityStart: {} } });
    }
  }

  sendAudio(pcm: Uint8Array): void {
    if (this.phase !== "streaming" || !this.ws) return;
    this.pacer.push(pcm, (chunk) => this.sendChunk(chunk));
  }

  finishInput(): void {
    if (this.phase !== "streaming" || !this.ws) return;
    this.phase = "finishing";
    this.pacer.flush((chunk) => this.sendChunk(chunk));
    this.send({ realtimeInput: { activityEnd: {} } });
  }

  close(): void {
    if (this.phase === "closed") return;
    this.phase = "closed";
    this.pacer.clear();
    this.clearGrace();
    const ws = this.ws;
    this.ws = null;
    safeCloseSocket(ws);
  }

  private clearGrace() {
    if (this.graceTimer !== null) {
      clearTimeout(this.graceTimer);
      this.graceTimer = null;
    }
  }

  private setupMessage(context: CaptureContext): Record<string, unknown> {
    const transcription: Record<string, unknown> = { languageCodes: [] };
    const vocabulary = geminiVocabulary(context);
    if (vocabulary.length > 0) transcription.customVocabulary = vocabulary;
    return {
      setup: {
        model: `models/${MODEL}`,
        generationConfig: { responseModalities: ["TEXT"] },
        inputAudioTranscription: transcription,
        realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
      },
    };
  }

  private sendChunk(chunk: Uint8Array) {
    this.send({
      realtimeInput: {
        audio: { data: toBase64(chunk), mimeType: "audio/pcm;rate=16000" },
      },
    });
  }

  private send(payload: Record<string, unknown>) {
    sendJsonMessage(this.ws, payload, (message) => this.onEvent?.({ type: "error", message }));
  }

  private handleMessage(raw: string, settle: (err?: Error) => void) {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    if ("setupComplete" in message) {
      settle();
      return;
    }

    const content = message.serverContent as Record<string, unknown> | undefined;
    if (content && typeof content === "object") {
      const interim = (content.interimInputTranscription as { text?: unknown } | undefined)?.text;
      if (typeof interim === "string") {
        this.interimText = interim;
        this.onEvent?.({ type: "interim", text: this.finalText + this.interimText });
      }
      const segment = (content.inputTranscription as { text?: unknown } | undefined)?.text;
      if (typeof segment === "string") {
        this.finalText += segment;
        this.interimText = "";
        if (this.phase === "streaming") {
          this.onEvent?.({ type: "definite", text: this.finalText });
        }
      }
      if (content.generationComplete === true && this.phase === "finishing") {
        this.emitFinal();
      }
    }

    const activity = message.voiceActivity as { type?: unknown } | undefined;
    if (activity?.type === "ACTIVITY_END" && this.phase === "finishing") {
      this.clearGrace();
      this.graceTimer = setTimeout(() => {
        if (this.phase !== "closed") this.emitFinal();
      }, EMPTY_GRACE_MS);
    }

    const error = message.error as { message?: unknown } | undefined;
    if (error && typeof error === "object") {
      const msg = typeof error.message === "string" ? error.message : "Server error";
      if (this.phase === "connecting") settle(new Error(msg));
      else this.onEvent?.({ type: "error", message: msg });
    }
  }

  private emitFinal() {
    if (this.phase === "done" || this.phase === "closed") return;
    this.phase = "done";
    this.clearGrace();
    this.onEvent?.({ type: "final", text: this.finalText + this.interimText });
  }
}
