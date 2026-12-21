import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createSessionController } from "../src/session.ts";
import { resolveConfig } from "../src/settings.ts";
import { SoundEffects } from "../src/sounds.ts";
import { formatDayKey, UsageStore } from "../src/usage.ts";
import type { ViewState } from "../src/view-model.ts";

function makeTestEnv() {
  const calls: Array<{ cmd: string; args?: unknown }> = [];
  const registered: string[] = [];
  const unregistered: string[] = [];
  let micReads: Array<ArrayBuffer | null> = [];
  let waitStop: (() => void) | null = null;
  let clipboardText = "";
  let failDeviceId = "";

  const metrix = {
    platform: "darwin" as const,
    system: async (cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "input.textPermission":
          return "granted";
        case "input.captureTarget":
          return "target-1";
        case "input.captureContext":
          return { texts: ["before cursor", "Editor — notes.md"] };
        case "microphone.start":
          if (failDeviceId && args?.deviceId === failDeviceId) {
            throw new Error("device unplugged");
          }
          return "mic-1";
        case "microphone.read": {
          if (micReads.length > 0) return micReads.shift()!;
          await new Promise<void>((resolve) => {
            waitStop = resolve;
          });
          return null;
        }
        case "microphone.stop":
          waitStop?.();
          waitStop = null;
          return undefined;
        case "microphone.cancel":
        case "input.releaseTarget":
        case "input.insertText":
          return undefined;
        default:
          return undefined;
      }
    },
    registerShortcut: async (key: string) => {
      registered.push(key);
    },
    registerHoldShortcut: async (key: string) => {
      registered.push(key);
    },
    unregisterShortcut: async (key: string) => {
      unregistered.push(key);
    },
    caniuse: async () => true,
    invalidate: () => {},
    secret: () => "AIza-key",
    toast: () => {},
    log: () => {},
    overlay: {
      open: async () => undefined,
      close: async () => undefined,
    },
  };

  Object.defineProperty(globalThis, "$metrix", { value: metrix, configurable: true });
  Object.defineProperty(globalThis, "navigator", {
    value: {
      clipboard: {
        writeText: async (text: string) => {
          clipboardText = text;
        },
      },
    },
    configurable: true,
  });

  const usage = new UsageStore();
  const sounds = new SoundEffects();
  let clock = 1_000;

  const config = resolveConfig(
    {
      engine: "gemini",
      geminiModel: "gemini-transcribe-1",
      triggerMode: "hold",
      pressReturnAfterPaste: true,
      muteWhileRecording: true,
      spaceBetweenCJKAndLatin: true,
      hotwords: "TinyKoe",
    },
    {},
  );

  const state: ViewState = {
    get phase() {
      return controller.phase;
    },
    get viaShortcut() {
      return controller.viaShortcut;
    },
    get streamsLive() {
      return controller.streamsLive;
    },
    zh: false,
    tab: "dictate",
    config,
    apiKeys: { gemini: true, doubao: false, openai: false },
    doubaoPlan: null,
    microphone: true,
    insertion: "ready",
    inputContext: true,
    muteAvailable: true,
    shortcutError: false,
    devices: [],
    levels: [],
    liveText: "",
    lastResult: null,
    notice: "",
    hudPill: null,
    test: { kind: "idle" },
    usageStats: usage.stats(),
    heatmap: usage.heatmap(),
    selectedDayKey: formatDayKey(new Date()),
    confirmClearUsage: false,
  };

  const mockFetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/models/")) return new Response("{}", { status: 200 });
    return new Response(
      JSON.stringify({
        status: "completed",
        steps: [{ type: "model_output", content: [{ type: "text", text: "在GitHub上发布" }] }],
      }),
      { status: 200 },
    );
  }) as typeof fetch;

  const controller = createSessionController({
    state,
    usage,
    sounds,
    refreshUsage: () => {
      state.usageStats = usage.stats();
      state.heatmap = usage.heatmap();
    },
    invalidate: () => metrix.invalidate(),
    providerDeps: { fetch: mockFetch },
    readKey: () => "AIza-key",
    now: () => clock,
  });

  return {
    state,
    controller,
    calls,
    registered,
    unregistered,
    setClock: (ms: number) => {
      clock = ms;
    },
    setMicReads: (frames: Array<ArrayBuffer | null>) => {
      micReads = frames;
    },
    setFailDeviceId: (id: string) => {
      failDeviceId = id;
    },
    getClipboard: () => clipboardText,
    metrix,
  };
}

describe("SessionController state machine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("discards hold presses shorter than 200 ms as misfires", async () => {
    const env = makeTestEnv();
    env.controller.onShortcutDown();
    await vi.advanceTimersByTimeAsync(0);
    expect(env.state.phase).toBe("listening");

    env.setClock(1_120); // 120 ms < 200 ms
    env.controller.onShortcutRelease();
    await vi.advanceTimersByTimeAsync(0);

    expect(env.state.phase).toBe("idle");
    expect(env.calls.some((c) => c.cmd === "input.insertText")).toBe(false);
    expect(env.state.usageStats.totalChars).toBe(0);
    expect(env.unregistered).toContain("Escape");
  });

  it("inserts spaced text with pressReturn, muteOutput, and records usage", async () => {
    const env = makeTestEnv();
    const samples = new Float32Array(1_600).fill(0.1);
    env.setMicReads([samples.buffer]);

    env.controller.onShortcutDown();
    await vi.advanceTimersByTimeAsync(0);
    expect(env.registered).toContain("Escape");

    env.setClock(2_500);
    env.controller.onShortcutRelease();
    await vi.advanceTimersByTimeAsync(10);

    const startCall = env.calls.find((c) => c.cmd === "microphone.start");
    expect(startCall?.args).toMatchObject({ sampleRate: 16_000, muteOutput: true });

    const insertCall = env.calls.find((c) => c.cmd === "input.insertText");
    expect(insertCall?.args).toEqual({
      token: "target-1",
      text: "在 GitHub 上发布",
      pressReturn: true,
    });
    expect(env.state.lastResult).toEqual({ text: "在 GitHub 上发布", status: "pasted" });
    expect(env.state.usageStats.todayChars).toBe("在 GitHub 上发布".length);
    expect(env.state.hudPill?.kind).toBe("pasted");
  });

  it("supports double-tap start, single-tap finish, and Esc cancellation", async () => {
    const env = makeTestEnv();
    env.state.config = { ...env.state.config, triggerMode: "double-tap" };

    // First tap does not start
    env.controller.onShortcutDown();
    expect(env.state.phase).toBe("idle");

    // Second tap within 350 ms starts
    env.setClock(1_250);
    env.controller.onShortcutDown();
    await vi.advanceTimersByTimeAsync(0);
    expect(env.state.phase).toBe("listening");

    // Esc cancels cleanly without inserting
    env.controller.cancel();
    await vi.advanceTimersByTimeAsync(0);
    expect(env.state.phase).toBe("idle");
    expect(env.calls.some((c) => c.cmd === "input.insertText")).toBe(false);
  });

  it("falls back to default microphone when picked device is unplugged", async () => {
    const env = makeTestEnv();
    env.state.config = {
      ...env.state.config,
      microphoneId: "usb-mic-1",
      microphoneName: "USB Mic",
    };
    env.setFailDeviceId("usb-mic-1");

    env.controller.toggleManual();
    await vi.advanceTimersByTimeAsync(0);
    expect(env.state.phase).toBe("listening");

    const starts = env.calls.filter((c) => c.cmd === "microphone.start");
    expect(starts).toHaveLength(2);
    expect((starts[0]?.args as Record<string, unknown>)?.deviceId).toBe("usb-mic-1");
    expect((starts[1]?.args as Record<string, unknown>)?.deviceId).toBeUndefined();
    env.controller.cancel();
  });
});
