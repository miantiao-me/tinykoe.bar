interface MicrophoneDevice {
  id: string;
  name: string;
  kind: string;
  channels: number;
  sampleRate: number;
  default: boolean;
}

interface MicrophoneStartOptions {
  deviceId?: string;
  sampleRate?: number;
  muteOutput?: boolean;
}

interface InputContextResult {
  texts: string[];
  imageDataURL?: string;
}

interface AudioVoiceHandle {
  stop(): void;
  close(): void;
}

interface AudioSoundHandle {
  play(options?: { volume?: number }): Promise<AudioVoiceHandle>;
  close(): Promise<void>;
}

declare const $metrix: {
  readonly platform: "darwin" | "windows" | "linux" | "js";
  system(command: "app.locale" | "input.captureTarget"): Promise<string>;
  system(command: "input.textPermission"): Promise<"granted" | "denied">;
  system(command: "microphone.devices"): Promise<MicrophoneDevice[]>;
  system(command: "microphone.start", args?: MicrophoneStartOptions): Promise<string>;
  system(command: "microphone.read", args: { token: string }): Promise<ArrayBuffer | null>;
  system(
    command: "microphone.stop" | "microphone.cancel" | "input.releaseTarget",
    args: { token: string },
  ): Promise<void>;
  system(
    command: "input.insertText",
    args: { token: string; text: string; pressReturn?: boolean },
  ): Promise<void>;
  system(
    command: "input.captureContext",
    args?: { includeScreenshot?: boolean },
  ): Promise<InputContextResult>;
  registerShortcut(shortcut: string): Promise<void>;
  registerHoldShortcut(shortcut: string): Promise<void>;
  unregisterShortcut(shortcut: string): Promise<void>;
  caniuse(name: string): Promise<boolean>;
  invalidate(): void;
  secret(key: string): string;
  toast(message: string): void;
  log(...args: unknown[]): void;
  settings: {
    openSystemPermission(name: "accessibility" | "screen-recording" | "microphone"): Promise<void>;
    open(opts: { section: "privacy" | "inputs" }): Promise<void>;
  };
  overlay?: {
    open(opts: { displays: "cursor"; clickThrough: true; showEscapeHint: false }): Promise<unknown>;
    close(): Promise<unknown>;
  };
  audio?: {
    createSound(opts: {
      samples: Float32Array;
      sampleRate: number;
      channels: number;
    }): Promise<AudioSoundHandle>;
  };
};

interface MetrixWebSocketOptions {
  protocols?: string | string[];
  headers?: Record<string, string>;
}

interface MetrixWebSocketErrorEvent extends Event {
  status?: number;
  message?: string;
}

type MetrixWebSocketConstructor = new (
  url: string | URL,
  protocolsOrOptions?: string | string[] | MetrixWebSocketOptions,
) => WebSocket;
