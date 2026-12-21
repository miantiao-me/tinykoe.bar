import { gunzipSync, gzipSync } from "https://esm.sh/fflate@0.8.4?bundle&target=es2022";

const PROTOCOL_VERSION = 0b0001;
const HEADER_WORDS = 0b0001; // 4 bytes

const MSG_FULL_CLIENT_REQUEST = 0b0001;
const MSG_AUDIO_ONLY = 0b0010;
const MSG_FULL_SERVER_RESPONSE = 0b1001;
const MSG_ERROR = 0b1111;

const FLAG_NONE = 0b0000;
const FLAG_HAS_SEQUENCE = 0b0001;
const FLAG_LAST_PACKET = 0b0010;

const SERIAL_NONE = 0b0000;
const SERIAL_JSON = 0b0001;

const COMPRESS_GZIP = 0b0001;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export type DoubaoServerMessage =
  | { type: "response"; json: Record<string, unknown>; isLast: boolean }
  | { type: "error"; code: number; message: string };

function buildFrame(
  msgType: number,
  flags: number,
  serialization: number,
  compression: number,
  payload: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(new ArrayBuffer(8 + payload.byteLength));
  frame[0] = (PROTOCOL_VERSION << 4) | HEADER_WORDS;
  frame[1] = (msgType << 4) | flags;
  frame[2] = (serialization << 4) | compression;
  frame[3] = 0x00;
  new DataView(frame.buffer).setUint32(4, payload.byteLength, false);
  frame.set(payload, 8);
  return frame;
}

export function buildFullClientRequest(json: Record<string, unknown>): Uint8Array<ArrayBuffer> {
  const raw = encoder.encode(JSON.stringify(json));
  const compressed = gzipSync(raw);
  return buildFrame(MSG_FULL_CLIENT_REQUEST, FLAG_NONE, SERIAL_JSON, COMPRESS_GZIP, compressed);
}

export function buildAudioFrame(pcm: Uint8Array, isLast: boolean): Uint8Array<ArrayBuffer> {
  const compressed = gzipSync(pcm);
  return buildFrame(
    MSG_AUDIO_ONLY,
    isLast ? FLAG_LAST_PACKET : FLAG_NONE,
    SERIAL_NONE,
    COMPRESS_GZIP,
    compressed,
  );
}

export function parseServerMessage(data: Uint8Array): DoubaoServerMessage {
  if (data.byteLength < 4) {
    throw new Error("Binary frame too short");
  }
  const b0 = data[0] ?? 0;
  const b1 = data[1] ?? 0;
  const b2 = data[2] ?? 0;

  const headerBytes = (b0 & 0x0f) * 4;
  if (headerBytes < 4 || headerBytes > data.byteLength) {
    throw new Error("Invalid binary frame header size");
  }
  const msgType = (b1 >> 4) & 0x0f;
  const flags = b1 & 0x0f;
  const serialization = (b2 >> 4) & 0x0f;
  const compression = b2 & 0x0f;

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = headerBytes;

  switch (msgType) {
    case MSG_FULL_SERVER_RESPONSE: {
      if ((flags & FLAG_HAS_SEQUENCE) !== 0) {
        if (data.byteLength < offset + 4) {
          throw new Error("Missing sequence field");
        }
        offset += 4;
      }
      const isLast = (flags & FLAG_LAST_PACKET) !== 0;
      if (data.byteLength < offset + 4) {
        throw new Error("Missing payload size");
      }
      const payloadSize = view.getUint32(offset, false);
      offset += 4;
      if (payloadSize > data.byteLength - offset) {
        throw new Error("Incomplete payload");
      }
      const rawPayload = data.subarray(offset, offset + payloadSize);
      const bytes = compression === COMPRESS_GZIP ? gunzipSync(rawPayload) : rawPayload;
      let json: Record<string, unknown> = {};
      if (serialization === SERIAL_JSON && bytes.byteLength > 0) {
        const parsed: unknown = JSON.parse(decoder.decode(bytes));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          json = parsed as Record<string, unknown>;
        }
      }
      return { type: "response", json, isLast };
    }
    case MSG_ERROR: {
      let code = 0;
      if (data.byteLength >= offset + 4) {
        code = view.getUint32(offset, false);
        offset += 4;
      }
      let message = "";
      if (data.byteLength >= offset + 4) {
        const msgSize = view.getUint32(offset, false);
        offset += 4;
        if (msgSize <= data.byteLength - offset) {
          message = decoder.decode(data.subarray(offset, offset + msgSize));
        }
      }
      return { type: "error", code, message };
    }
    default:
      throw new Error(`Unknown binary message type: ${msgType}`);
  }
}
