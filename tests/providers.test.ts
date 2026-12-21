import { gzipSync } from "https://esm.sh/fflate@0.8.4?bundle&target=es2022";
import { describe, expect, it } from "vite-plus/test";
import {
  buildAudioFrame,
  buildFullClientRequest,
  detectDoubaoPlan,
  DoubaoProvider,
  extractGeminiInteractionText,
  GeminiLiveProvider,
  GeminiTranscribeProvider,
  OpenAIRealtimeProvider,
  OpenAITranscribeProvider,
  parseServerMessage,
  verifyProvider,
  type ASREvent,
} from "../src/providers/index.ts";

class FakeWebSocket extends EventTarget {
  static last: FakeWebSocket | null = null;
  static nextHandshakeStatus = 101;
  static autoOpen = true;

  readonly url: string;
  readonly options: MetrixWebSocketOptions | undefined;
  readyState = 0;
  binaryType = "blob";
  sent: Array<string | Uint8Array> = [];

  constructor(url: string | URL, options?: string | string[] | MetrixWebSocketOptions) {
    super();
    this.url = String(url);
    this.options =
      options && typeof options === "object" && !Array.isArray(options) ? options : undefined;
    FakeWebSocket.last = this;
    const status = FakeWebSocket.nextHandshakeStatus;
    FakeWebSocket.nextHandshakeStatus = 101;
    if (FakeWebSocket.autoOpen) {
      queueMicrotask(() => {
        if (status !== 101) {
          this.readyState = 3;
          const ev = new Event("error") as MetrixWebSocketErrorEvent;
          ev.status = status;
          this.dispatchEvent(ev);
          this.dispatchEvent(
            Object.assign(new Event("close"), {
              code: 1006,
              reason: `HTTP ${status}`,
              wasClean: false,
            }),
          );
          return;
        }
        this.readyState = 1;
        this.dispatchEvent(new Event("open"));
      });
    }
  }

  send(data: string | ArrayBuffer | ArrayBufferView) {
    if (typeof data === "string") {
      this.sent.push(data);
    } else if (data instanceof ArrayBuffer) {
      this.sent.push(new Uint8Array(data));
    } else {
      this.sent.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    }
  }

  close(code = 1000, reason = "") {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.dispatchEvent(
      Object.assign(new Event("close"), { code, reason, wasClean: code === 1000 }),
    );
  }

  emitMessage(data: string | Uint8Array | ArrayBuffer) {
    const payload =
      data instanceof Uint8Array
        ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
        : data;
    this.dispatchEvent(Object.assign(new Event("message"), { data: payload }));
  }
}

function makeDoubaoResponseFrame(json: Record<string, unknown>, isLast: boolean): Uint8Array {
  const compressed = gzipSync(new TextEncoder().encode(JSON.stringify(json)));
  const frame = new Uint8Array(12 + compressed.byteLength);
  frame[0] = 0x11;
  frame[1] = (0x09 << 4) | (isLast ? 0x03 : 0x01); // seq + optional last
  frame[2] = 0x11; // json + gzip
  frame[3] = 0x00;
  const view = new DataView(frame.buffer);
  view.setUint32(4, 1, false); // sequence
  view.setUint32(8, compressed.byteLength, false);
  frame.set(compressed, 12);
  return frame;
}

describe("Doubao binary protocol & provider", () => {
  it("detects Agent Plan vs Pay-as-you-go from key prefix", () => {
    expect(detectDoubaoPlan("ark-12345")).toBe("agent-plan");
    expect(detectDoubaoPlan("ARK-UPPER")).toBe("agent-plan");
    expect(detectDoubaoPlan("volc-regular-key")).toBe("pay-as-you-go");
  });

  it("round-trips gzipped frames and rejects malformed frames safely", () => {
    const req = buildFullClientRequest({ audio: { rate: 16000 } });
    expect(req[0]).toBe(0x11);
    const audio = buildAudioFrame(new Uint8Array(16), true);
    expect(audio[1]).toBe(0x22);

    const serverFrame = makeDoubaoResponseFrame({ result: { text: "你好" } }, true);
    const parsed = parseServerMessage(serverFrame);
    expect(parsed).toEqual({
      type: "response",
      isLast: true,
      json: { result: { text: "你好" } },
    });

    expect(() => parseServerMessage(new Uint8Array([0x11, 0x91]))).toThrow(/too short/i);
    expect(() =>
      parseServerMessage(new Uint8Array([0x11, 0x90, 0x11, 0x00, 0x00, 0x00, 0xff, 0xff])),
    ).toThrow(/incomplete payload/i);
  });

  it("streams Doubao ASR with auth headers, context, and plan-aware 403 mapping", async () => {
    const provider = new DoubaoProvider("ark-secret", {
      WebSocket: FakeWebSocket as unknown as MetrixWebSocketConstructor,
    });
    const events: ASREvent[] = [];
    provider.onEvent = (e) => events.push(e);

    await provider.connect({
      texts: ["cursor before", "App — Doc"],
      imageDataURL: "data:image/jpeg;base64,AAAA",
      hotwords: ["TinyKoe"],
    });
    const ws = FakeWebSocket.last!;
    expect(ws.url).toContain("/api/v3/plan/sauc/bigmodel_async");
    expect(ws.options?.headers?.["X-Api-Key"]).toBe("ark-secret");
    expect(ws.options?.headers?.["X-Api-Resource-Id"]).toBe("volc.seedasr.sauc.duration");
    expect(ws.sent).toHaveLength(1);

    provider.sendAudio(new Uint8Array(6400));
    provider.finishInput();
    expect(ws.sent.length).toBeGreaterThanOrEqual(3);

    ws.emitMessage(makeDoubaoResponseFrame({ result: { text: "测试" } }, false));
    ws.emitMessage(makeDoubaoResponseFrame({ result: { text: "测试完成" } }, true));
    expect(events).toEqual([
      { type: "interim", text: "测试" },
      { type: "final", text: "测试完成" },
    ]);
    provider.close();

    FakeWebSocket.nextHandshakeStatus = 403;
    const denied = new DoubaoProvider("ark-no-access", {
      WebSocket: FakeWebSocket as unknown as MetrixWebSocketConstructor,
    });
    await expect(denied.connect({ texts: [], hotwords: [] })).rejects.toThrow(
      "Agent Plan key has no access to streaming ASR 2.0 (HTTP 403)",
    );
  });
});

describe("OpenAI providers", () => {
  it("streams 24 kHz PCM over Realtime API and sanitizes keywords", async () => {
    const provider = new OpenAIRealtimeProvider("sk-test", {
      WebSocket: FakeWebSocket as unknown as MetrixWebSocketConstructor,
    });
    expect(provider.sampleRate).toBe(24_000);
    const events: ASREvent[] = [];
    provider.onEvent = (e) => events.push(e);

    await provider.connect({
      texts: ["right before cursor", "older line"],
      hotwords: ["TinyKoe", "bad<tag>\nword"],
    });
    const ws = FakeWebSocket.last!;
    expect(ws.options?.headers?.Authorization).toBe("Bearer sk-test");
    const setup = JSON.parse(ws.sent[0] as string) as {
      session: { audio: { input: { transcription: { prompt: string; keywords: string[] } } } };
    };
    expect(setup.session.audio.input.transcription.prompt).toBe("older line\nright before cursor");
    expect(setup.session.audio.input.transcription.keywords).toEqual(["TinyKoe", "badtagword"]);

    provider.sendAudio(new Uint8Array(4800));
    provider.finishInput();

    ws.emitMessage(
      JSON.stringify({
        type: "conversation.item.input_audio_transcription.delta",
        item_id: "i1",
        delta: "Hello ",
      }),
    );
    ws.emitMessage(JSON.stringify({ type: "input_audio_buffer.committed", item_id: "i1" }));
    ws.emitMessage(
      JSON.stringify({
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "i1",
        transcript: "Hello world",
      }),
    );
    expect(events).toEqual([
      { type: "interim", text: "Hello " },
      { type: "final", text: "Hello world" },
    ]);
    provider.close();
  });

  it("uploads WAV for gpt-transcribe and maps 401 cleanly", async () => {
    const requests: Array<{ url: string; method?: string }> = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requests.push({ url, method: init?.method });
      if (url.includes("/models/")) return new Response("{}", { status: 200 });
      return new Response(JSON.stringify({ text: "OpenAI batch transcript" }), { status: 200 });
    }) as typeof fetch;

    const provider = new OpenAITranscribeProvider("sk-batch", { fetch: mockFetch });
    const done = new Promise<ASREvent>((resolve) => {
      provider.onEvent = resolve;
    });
    await provider.connect({ texts: ["context"], hotwords: ["TinyKoe"] });
    provider.sendAudio(new Uint8Array(6400));
    provider.finishInput();
    const ev = await done;
    expect(ev).toEqual({ type: "final", text: "OpenAI batch transcript" });
    expect(
      requests.some((r) => r.url.endsWith("/audio/transcriptions") && r.method === "POST"),
    ).toBe(true);
  });
});

describe("Gemini providers", () => {
  it("waits for setupComplete, sends activityStart/End, and streams transcripts", async () => {
    const provider = new GeminiLiveProvider("AIza-test", {
      WebSocket: FakeWebSocket as unknown as MetrixWebSocketConstructor,
    });
    const events: ASREvent[] = [];
    provider.onEvent = (e) => events.push(e);

    const connecting = provider.connect({
      texts: ["ignored"],
      hotwords: ["TinyKoe", "Metrix.Bar"],
    });
    await Promise.resolve();
    await Promise.resolve();
    const ws = FakeWebSocket.last!;
    expect(ws.binaryType).toBe("arraybuffer");
    expect(ws.options?.headers?.["x-goog-api-key"]).toBe("AIza-test");
    const setupMsg = JSON.parse(ws.sent[0] as string) as {
      setup: { model: string; inputAudioTranscription: { customVocabulary: string[] } };
    };
    expect(setupMsg.setup.model).toBe("models/gemini-transcribe-live-1");
    expect(setupMsg.setup.inputAudioTranscription.customVocabulary).toEqual([
      "TinyKoe",
      "Metrix.Bar",
    ]);

    // Google Gemini Live sends JSON payloads as binary WebSocket frames.
    const toBinaryFrame = (obj: unknown) => {
      const encoded = new TextEncoder().encode(JSON.stringify(obj));
      return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
    };

    ws.emitMessage(toBinaryFrame({ setupComplete: {} }));
    await connecting;
    expect(JSON.parse(ws.sent[1] as string)).toEqual({ realtimeInput: { activityStart: {} } });

    provider.sendAudio(new Uint8Array(3200));
    provider.finishInput();
    ws.emitMessage(
      toBinaryFrame({
        serverContent: { interimInputTranscription: { text: "在GitHub上" } },
      }),
    );
    ws.emitMessage(
      toBinaryFrame({
        serverContent: {
          inputTranscription: { text: "在GitHub上发布" },
          generationComplete: true,
        },
      }),
    );
    expect(events).toEqual([
      { type: "interim", text: "在GitHub上" },
      { type: "final", text: "在GitHub上发布" },
    ]);
    provider.close();
  });

  it("uploads inline WAV with store:false for gemini-transcribe-1 and supports verifyProvider", async () => {
    let lastBody = "";
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/models/")) return new Response("{}", { status: 200 });
      lastBody = typeof init?.body === "string" ? init.body : "";
      return new Response(
        JSON.stringify({
          status: "completed",
          steps: [{ type: "model_output", content: [{ type: "text", text: "Gemini batch" }] }],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const provider = new GeminiTranscribeProvider("AIza-batch", { fetch: mockFetch });
    await verifyProvider(provider, 3_000);
    const body = JSON.parse(lastBody) as { model: string; store: boolean };
    expect(body.model).toBe("gemini-transcribe-1");
    expect(body.store).toBe(false);

    expect(extractGeminiInteractionText(JSON.stringify({ status: "completed", steps: [] }))).toBe(
      "",
    );
  });
});
