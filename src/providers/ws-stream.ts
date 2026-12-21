import { concatBytes } from "../audio-utils.ts";
import { toErrorMessage } from "./provider.ts";

const textDecoder = new TextDecoder();

/**
 * Accumulates variable-size PCM chunks and emits fixed-size packets for
 * streaming ASR protocols, flushing any remainder when input finishes.
 */
export class AudioPacer {
  private readonly packetBytes: number;
  private pending: Uint8Array[] = [];
  private pendingBytes = 0;

  constructor(packetBytes: number) {
    this.packetBytes = packetBytes;
  }

  push(pcm: Uint8Array, onPacket: (chunk: Uint8Array) => void) {
    if (pcm.byteLength === 0) return;
    this.pending.push(pcm);
    this.pendingBytes += pcm.byteLength;
    while (this.pendingBytes >= this.packetBytes) {
      const merged = concatBytes(this.pending);
      const chunk = merged.subarray(0, this.packetBytes);
      const rest = merged.subarray(this.packetBytes);
      this.pending = rest.byteLength > 0 ? [rest] : [];
      this.pendingBytes = rest.byteLength;
      onPacket(chunk);
    }
  }

  flush(onPacket: (chunk: Uint8Array) => void) {
    if (this.pendingBytes === 0) return;
    const remaining = concatBytes(this.pending);
    this.clear();
    onPacket(remaining);
  }

  clear() {
    this.pending = [];
    this.pendingBytes = 0;
  }
}

export type StreamPhase = "idle" | "connecting" | "streaming" | "finishing" | "done" | "closed";

export function safeCloseSocket(ws: WebSocket | null) {
  if (!ws || (ws.readyState !== 0 && ws.readyState !== 1)) return;
  try {
    ws.close(1000, "");
  } catch {
    /* Closing an already-closing socket is safe to ignore. */
  }
}

export function sendJsonMessage(
  ws: WebSocket | null,
  payload: Record<string, unknown>,
  onError: (message: string) => void,
) {
  if (!ws || ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch (err) {
    onError(toErrorMessage(err));
  }
}

export function extractHandshakeStatus(closeReason: string, errorStatus: number): number {
  if (errorStatus > 0) return errorStatus;
  const match = /^HTTP (\d+)$/.exec(closeReason);
  return match ? Number(match[1]) : 0;
}

export function decodeMessageBytes(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}

export function decodeMessageText(data: unknown): string | null {
  if (typeof data === "string") return data;
  const bytes = decodeMessageBytes(data);
  return bytes ? textDecoder.decode(bytes) : null;
}

export interface ConnectWebSocketOptions {
  ws: WebSocket;
  timeoutMs?: number;
  timeoutMessage?: string;
  /** When true, resolves immediately after onOpen returns; when false, caller resolves via settle(). */
  resolveOnOpen?: boolean;
  isClosed: () => boolean;
  onAbort: () => void;
  onOpen: (settle: (err?: Error) => void) => void;
  onMessage: (data: unknown, settle: (err?: Error) => void) => void;
  formatHandshakeError: (status: number, reason: string) => string;
  onPostOpenClose: (code: number, reason: string) => void;
}

/**
 * Unified WebSocket handshake and lifecycle driver shared by all streaming ASR
 * providers. Guarantees single settlement, timeout cleanup, and HTTP handshake
 * status extraction.
 */
export function connectWebSocket(opts: ConnectWebSocketOptions): Promise<void> {
  const { ws } = opts;
  // Receive binary WebSocket frames (e.g. Gemini Live JSON frames & Doubao binary frames)
  // directly as ArrayBuffer instead of the default Blob wrapper.
  ws.binaryType = "arraybuffer";
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const timeoutMessage = opts.timeoutMessage ?? "Connection timed out";
  const resolveOnOpen = opts.resolveOnOpen ?? true;

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let errorStatus = 0;
    let errorMessage = "";

    const settle = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };

    const timer = setTimeout(() => {
      if (settled) return;
      opts.onAbort();
      settle(new Error(timeoutMessage));
    }, timeoutMs);

    ws.addEventListener("open", () => {
      if (opts.isClosed()) return;
      try {
        opts.onOpen(settle);
        if (resolveOnOpen) settle();
      } catch (err) {
        settle(err instanceof Error ? err : new Error(String(err)));
      }
    });

    ws.addEventListener("message", (event) => {
      if (opts.isClosed()) return;
      opts.onMessage((event as MessageEvent).data, settle);
    });

    ws.addEventListener("error", (event) => {
      const errEv = event as MetrixWebSocketErrorEvent;
      if (errEv.status) errorStatus = errEv.status;
      if (errEv.message) errorMessage = errEv.message;
      if (!settled && (resolveOnOpen || errorStatus > 0)) {
        opts.onAbort();
        settle(
          new Error(
            opts.formatHandshakeError(errorStatus, errorMessage || "WebSocket connection failed"),
          ),
        );
      }
    });

    ws.addEventListener("close", (event) => {
      const closeEv = event as CloseEvent;
      if (!settled) {
        opts.onAbort();
        const status = extractHandshakeStatus(closeEv.reason, errorStatus);
        settle(new Error(opts.formatHandshakeError(status, closeEv.reason || "Connection closed")));
        return;
      }
      if (!opts.isClosed()) {
        opts.onPostOpenClose(closeEv.code, closeEv.reason);
      }
    });
  });
}
