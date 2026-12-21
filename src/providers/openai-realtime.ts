import { toBase64 } from "../audio-utils.ts";
import { openaiErrorMessage, openaiKeywords, openaiPrompt } from "./openai-shared.ts";
import type { ASREvent, ASRProvider, CaptureContext, ProviderDeps } from "./provider.ts";
import {
  AudioPacer,
  connectWebSocket,
  decodeMessageText,
  safeCloseSocket,
  sendJsonMessage,
  type StreamPhase,
} from "./ws-stream.ts";

const ENDPOINT = "wss://api.openai.com/v1/realtime?intent=transcription";
const PACKET_BYTES = 4_800; // 100 ms of 24 kHz Int16 mono PCM

export class OpenAIRealtimeProvider implements ASRProvider {
  readonly sampleRate = 24_000;
  readonly streamsLive = true;
  onEvent: ((event: ASREvent) => void) | null = null;

  private readonly apiKey: string;
  private readonly WS: MetrixWebSocketConstructor;
  private readonly pacer = new AudioPacer(PACKET_BYTES);
  private ws: WebSocket | null = null;
  private phase: StreamPhase = "idle";
  private itemOrder: string[] = [];
  private itemText = new Map<string, string>();
  private committedItemID: string | null = null;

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
    this.itemOrder = [];
    this.itemText.clear();
    this.committedItemID = null;

    const ws = new this.WS(ENDPOINT, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
    });
    this.ws = ws;

    await connectWebSocket({
      ws,
      isClosed: () => this.phase === "closed",
      onAbort: () => this.close(),
      onOpen: () => {
        this.phase = "streaming";
        ws.send(JSON.stringify(this.sessionUpdate(context)));
      },
      onMessage: (data) => {
        const text = decodeMessageText(data);
        if (text !== null) this.handleMessage(text);
      },
      formatHandshakeError: (status, reason) => (status > 0 ? openaiErrorMessage(status) : reason),
      onPostOpenClose: (code, reason) => {
        if (code === 1000) this.onEvent?.({ type: "closed" });
        else this.onEvent?.({ type: "error", message: reason || `Connection closed (${code})` });
      },
    });
  }

  sendAudio(pcm: Uint8Array): void {
    if (this.phase !== "streaming" || !this.ws) return;
    this.pacer.push(pcm, (chunk) => this.sendChunk(chunk));
  }

  finishInput(): void {
    if (this.phase !== "streaming" || !this.ws) return;
    this.phase = "finishing";
    this.pacer.flush((chunk) => this.sendChunk(chunk));
    this.send({ type: "input_audio_buffer.commit" });
  }

  close(): void {
    if (this.phase === "closed") return;
    this.phase = "closed";
    this.pacer.clear();
    const ws = this.ws;
    this.ws = null;
    safeCloseSocket(ws);
  }

  private sessionUpdate(context: CaptureContext): Record<string, unknown> {
    const transcription: Record<string, unknown> = { model: "gpt-live-transcribe" };
    const prompt = openaiPrompt(context);
    if (prompt) transcription.prompt = prompt;
    const keywords = openaiKeywords(context);
    if (keywords.length > 0) transcription.keywords = keywords;
    return {
      type: "session.update",
      session: {
        type: "transcription",
        audio: {
          input: {
            format: { type: "audio/pcm", rate: 24_000 },
            transcription,
            turn_detection: null,
          },
        },
      },
    };
  }

  private sendChunk(chunk: Uint8Array) {
    this.send({ type: "input_audio_buffer.append", audio: toBase64(chunk) });
  }

  private send(payload: Record<string, unknown>) {
    sendJsonMessage(this.ws, payload, (message) => this.onEvent?.({ type: "error", message }));
  }

  private handleMessage(raw: string) {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = typeof event.type === "string" ? event.type : "";
    const itemID = typeof event.item_id === "string" ? event.item_id : "";

    switch (type) {
      case "conversation.item.input_audio_transcription.delta": {
        const delta = typeof event.delta === "string" ? event.delta : "";
        if (!delta) return;
        this.noteItem(itemID);
        this.itemText.set(itemID, (this.itemText.get(itemID) ?? "") + delta);
        this.onEvent?.({ type: "interim", text: this.transcript() });
        return;
      }
      case "conversation.item.input_audio_transcription.completed": {
        this.noteItem(itemID);
        if (typeof event.transcript === "string") {
          this.itemText.set(itemID, event.transcript);
        }
        const isLastTurn = this.committedItemID === null || this.committedItemID === itemID;
        if (isLastTurn && this.phase === "finishing") {
          this.emitFinal();
        } else {
          this.onEvent?.({ type: "definite", text: this.transcript() });
        }
        return;
      }
      case "input_audio_buffer.committed": {
        this.committedItemID = itemID;
        return;
      }
      case "conversation.item.input_audio_transcription.failed": {
        const errObj = event.error as { message?: unknown } | undefined;
        const msg = typeof errObj?.message === "string" ? errObj.message : "Transcription failed";
        this.onEvent?.({ type: "error", message: msg });
        return;
      }
      case "error": {
        const errObj = event.error as { code?: unknown; message?: unknown } | undefined;
        const code = typeof errObj?.code === "string" ? errObj.code : "";
        const message = typeof errObj?.message === "string" ? errObj.message : "Server error";
        if (code === "input_audio_buffer_commit_empty") {
          this.emitFinal();
        } else if (code === "invalid_api_key") {
          this.onEvent?.({ type: "error", message: openaiErrorMessage(401) });
        } else {
          this.onEvent?.({ type: "error", message });
        }
      }
    }
  }

  private noteItem(itemID: string) {
    if (!this.itemText.has(itemID)) {
      this.itemOrder.push(itemID);
      this.itemText.set(itemID, "");
    }
  }

  private transcript(): string {
    return this.itemOrder.map((id) => this.itemText.get(id) ?? "").join("");
  }

  private emitFinal() {
    if (this.phase === "done" || this.phase === "closed") return;
    this.phase = "done";
    this.onEvent?.({ type: "final", text: this.transcript() });
  }
}
