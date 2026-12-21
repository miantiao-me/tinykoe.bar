import { buildAudioFrame, buildFullClientRequest, parseServerMessage } from "./doubao-frame.ts";
import {
  detectDoubaoPlan,
  isContextEmpty,
  toErrorMessage,
  type ASREvent,
  type ASRProvider,
  type CaptureContext,
  type DoubaoPlan,
  type ProviderDeps,
} from "./provider.ts";
import {
  AudioPacer,
  connectWebSocket,
  decodeMessageBytes,
  safeCloseSocket,
  type StreamPhase,
} from "./ws-stream.ts";

const RESOURCE_ID = "volc.seedasr.sauc.duration";
const PACKET_BYTES = 6_400; // 200 ms of 16 kHz Int16 mono PCM

const ENDPOINTS: Record<DoubaoPlan, string> = {
  "agent-plan": "wss://openspeech.bytedance.com/api/v3/plan/sauc/bigmodel_async",
  "pay-as-you-go": "wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async",
};

function handshakeError(status: number, plan: DoubaoPlan, fallback: string): string {
  switch (status) {
    case 401:
      return "Invalid API key (HTTP 401)";
    case 403:
      return `${plan === "agent-plan" ? "Agent Plan" : "Pay-as-you-go"} key has no access to streaming ASR 2.0 (HTTP 403)`;
    case 429:
      return "Rate limited or quota exhausted (HTTP 429)";
    default:
      return status > 0 ? `Server refused connection (HTTP ${status})` : fallback;
  }
}

export class DoubaoProvider implements ASRProvider {
  readonly sampleRate = 16_000;
  readonly streamsLive = true;
  readonly plan: DoubaoPlan;
  onEvent: ((event: ASREvent) => void) | null = null;

  private readonly apiKey: string;
  private readonly WS: MetrixWebSocketConstructor;
  private readonly pacer = new AudioPacer(PACKET_BYTES);
  private ws: WebSocket | null = null;
  private phase: StreamPhase = "idle";

  constructor(apiKey: string, deps: ProviderDeps = {}) {
    this.apiKey = apiKey.trim();
    this.plan = detectDoubaoPlan(this.apiKey);
    this.WS = deps.WebSocket ?? (globalThis.WebSocket as unknown as MetrixWebSocketConstructor);
  }

  finishTimeoutMs(): number {
    return 6_000;
  }

  async connect(context: CaptureContext): Promise<void> {
    if (!this.apiKey) throw new Error("Missing API key");
    this.pacer.clear();
    this.phase = "connecting";

    const connectID = crypto.randomUUID().toLowerCase();
    const ws = new this.WS(ENDPOINTS[this.plan], {
      headers: {
        "X-Api-Key": this.apiKey,
        "X-Api-Resource-Id": RESOURCE_ID,
        "X-Api-Connect-Id": connectID,
        "X-Api-Request-Id": connectID,
        "X-Api-Sequence": "-1",
      },
    });
    this.ws = ws;

    await connectWebSocket({
      ws,
      isClosed: () => this.phase === "closed",
      onAbort: () => this.close(),
      onOpen: () => {
        this.phase = "streaming";
        ws.send(buildFullClientRequest(this.buildPayload(context)));
      },
      onMessage: (data) => {
        const bytes = decodeMessageBytes(data);
        if (bytes) this.handleBinary(bytes);
      },
      formatHandshakeError: (status, reason) => handshakeError(status, this.plan, reason),
      onPostOpenClose: (code, reason) => {
        if (code === 1000) this.onEvent?.({ type: "closed" });
        else this.onEvent?.({ type: "error", message: reason || `Connection closed (${code})` });
      },
    });
  }

  sendAudio(pcm: Uint8Array): void {
    if (this.phase !== "streaming" || !this.ws) return;
    this.pacer.push(pcm, (chunk) => this.sendChunk(chunk, false));
  }

  finishInput(): void {
    if (this.phase !== "streaming" || !this.ws) return;
    this.phase = "finishing";
    this.pacer.flush((chunk) => this.sendChunk(chunk, false));
    this.sendChunk(new Uint8Array(0), true);
  }

  close(): void {
    if (this.phase === "closed") return;
    this.phase = "closed";
    this.pacer.clear();
    const ws = this.ws;
    this.ws = null;
    safeCloseSocket(ws);
  }

  private sendChunk(chunk: Uint8Array, isLast: boolean) {
    if (!this.ws || this.ws.readyState !== 1) return;
    try {
      this.ws.send(buildAudioFrame(chunk, isLast));
    } catch (err) {
      this.onEvent?.({ type: "error", message: toErrorMessage(err) });
    }
  }

  private buildPayload(context: CaptureContext): Record<string, unknown> {
    const req: Record<string, unknown> = {
      model_name: "bigmodel",
      enable_itn: true,
      enable_punc: true,
      enable_ddc: true,
      enable_nonstream: true,
      result_type: "full",
      show_utterances: true,
    };

    if (!isContextEmpty(context)) {
      const corpusContext: Record<string, unknown> = {};
      if (context.hotwords.length > 0) {
        corpusContext.hotwords = context.hotwords.map((word) => ({ word }));
      }
      const contextData: Record<string, string>[] = context.texts.map((text) => ({ text }));
      if (context.imageDataURL) {
        contextData.push({ image_url: context.imageDataURL });
      }
      if (contextData.length > 0) {
        corpusContext.context_type = "dialog_ctx";
        corpusContext.context_data = contextData;
      }
      req.corpus = { context: JSON.stringify(corpusContext) };
    }

    return {
      user: { uid: "tinykoe" },
      audio: { format: "pcm", codec: "raw", rate: 16_000, bits: 16, channel: 1 },
      request: req,
    };
  }

  private handleBinary(data: Uint8Array) {
    try {
      const msg = parseServerMessage(data);
      if (msg.type === "error") {
        this.onEvent?.({ type: "error", message: `Error ${msg.code}: ${msg.message}` });
        return;
      }
      const result = msg.json.result as Record<string, unknown> | undefined;
      const text = typeof result?.text === "string" ? result.text : "";
      const utterances = Array.isArray(result?.utterances)
        ? (result.utterances as Record<string, unknown>[])
        : [];
      const hasDefinite = utterances.some((item) => item?.definite === true);
      if (msg.isLast) this.onEvent?.({ type: "final", text });
      else if (hasDefinite) this.onEvent?.({ type: "definite", text });
      else if (text.length > 0) this.onEvent?.({ type: "interim", text });
    } catch (err) {
      this.onEvent?.({ type: "error", message: toErrorMessage(err) });
    }
  }
}
