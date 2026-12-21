import { concatBytes, encodeWAV } from "../audio-utils.ts";
import {
  emptyContext,
  fetchNoRedirect,
  toErrorMessage,
  warmUpEndpoint,
  type ASREvent,
  type ASRProvider,
  type CaptureContext,
  type ProviderDeps,
} from "./provider.ts";

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

type UploadPhase = "idle" | "recording" | "uploading" | "closed";

export interface UploadRequest {
  url: string;
  headers: Record<string, string>;
  body: BodyInit;
}

export interface UploadProviderSpec {
  maxTimeoutMs: number;
  minSeconds?: number;
  unexpectedResponseMessage: string;
  warmUp(apiKey: string): { url: string; headers: Record<string, string> };
  buildRequest(apiKey: string, wav: Uint8Array, context: CaptureContext): UploadRequest;
  formatHttpError(status: number, bodyText: string): string;
  parseText(bodyText: string): string | null;
}

/** Shared recording, WAV encoding, warm-up, and no-redirect upload lifecycle for REST ASR engines. */
export class UploadASRProvider implements ASRProvider {
  readonly sampleRate = 16_000;
  readonly streamsLive = false;
  onEvent: ((event: ASREvent) => void) | null = null;

  private readonly apiKey: string;
  private readonly fetchFn: typeof globalThis.fetch;
  private readonly spec: UploadProviderSpec;
  private chunks: Uint8Array[] = [];
  private context: CaptureContext = emptyContext();
  private phase: UploadPhase = "idle";
  private warmUpController: AbortController | null = null;
  private uploadController: AbortController | null = null;

  constructor(apiKey: string, spec: UploadProviderSpec, deps: ProviderDeps = {}) {
    this.apiKey = apiKey.trim();
    this.spec = spec;
    this.fetchFn = deps.fetch ?? globalThis.fetch;
  }

  finishTimeoutMs(audioSeconds: number): number {
    return Math.min(this.spec.maxTimeoutMs, Math.round((10 + audioSeconds * 0.3) * 1_000));
  }

  connect(context: CaptureContext): Promise<void> {
    if (!this.apiKey) return Promise.reject(new Error("Missing API key"));
    this.context = context;
    this.chunks = [];
    this.phase = "recording";
    const warm = this.spec.warmUp(this.apiKey);
    this.warmUpController = warmUpEndpoint(this.fetchFn, warm.url, warm.headers);
    return Promise.resolve();
  }

  sendAudio(pcm: Uint8Array): void {
    if (this.phase !== "recording" || pcm.byteLength === 0) return;
    this.chunks.push(pcm);
  }

  finishInput(): void {
    if (this.phase !== "recording") return;
    this.phase = "uploading";
    void this.upload();
  }

  close(): void {
    if (this.phase === "closed") return;
    this.phase = "closed";
    this.warmUpController?.abort();
    this.warmUpController = null;
    this.uploadController?.abort();
    this.uploadController = null;
    this.chunks = [];
  }

  private async upload() {
    const pcm = concatBytes(this.chunks);
    this.chunks = [];

    const minBytes = this.spec.minSeconds
      ? Math.floor(this.sampleRate * this.spec.minSeconds) * 2
      : 1;
    if (pcm.byteLength < minBytes) {
      this.onEvent?.({ type: "final", text: "" });
      return;
    }

    const wav = encodeWAV(pcm, this.sampleRate);
    if (wav.byteLength > MAX_UPLOAD_BYTES) {
      this.onEvent?.({
        type: "error",
        message: "Recording is too long to transcribe (25 MB limit)",
      });
      return;
    }

    const request = this.spec.buildRequest(this.apiKey, wav, this.context);
    const controller = new AbortController();
    this.uploadController = controller;
    try {
      const outcome = await fetchNoRedirect(this.fetchFn, request.url, {
        method: "POST",
        headers: request.headers,
        body: request.body,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(this.spec.maxTimeoutMs)]),
      });
      if (this.phase === "closed") return;
      if ("redirectStatus" in outcome) {
        this.onEvent?.({
          type: "error",
          message: `Unexpected redirect (HTTP ${outcome.redirectStatus})`,
        });
        return;
      }
      if (outcome.status !== 200) {
        this.onEvent?.({
          type: "error",
          message: this.spec.formatHttpError(outcome.status, outcome.bodyText),
        });
        return;
      }
      const text = this.spec.parseText(outcome.bodyText);
      if (text === null) {
        this.onEvent?.({ type: "error", message: this.spec.unexpectedResponseMessage });
        return;
      }
      this.onEvent?.({ type: "final", text });
    } catch (err) {
      if (this.phase !== "closed") {
        this.onEvent?.({ type: "error", message: toErrorMessage(err) });
      }
    } finally {
      this.uploadController = null;
    }
  }
}
