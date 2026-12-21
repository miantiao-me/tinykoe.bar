import { float32ToInt16PCM, rmsLevel } from "./audio-utils.ts";
import { applyCJKSpacing } from "./cjk-spacing.ts";
import { canCaptureTarget, deliverTranscript, releaseTarget } from "./delivery.ts";
import { createHudController } from "./hud-controller.ts";
import {
  createProvider,
  engineStreamsLive,
  engineSupportsScreenshot,
  engineSupportsWindowContext,
  type ASREvent,
  type ASRProvider,
  type CaptureContext,
  type ProviderDeps,
} from "./providers/index.ts";
import { readApiKey, type ResolvedConfig } from "./settings.ts";
import type { SoundEffects } from "./sounds.ts";
import { formatError } from "./ui.ts";
import type { UsageStore } from "./usage.ts";
import type { SessionPhase, ViewState } from "./view-model.ts";

const HOLD_MISFIRE_MS = 200;
const DOUBLE_TAP_WINDOW_MS = 350;
const MAX_RECORDING_MS = 290_000;

type ProviderLink =
  | { kind: "connecting"; buffer: Uint8Array[] }
  | { kind: "ready" }
  | { kind: "finished" };

interface ActiveSession {
  id: number;
  shortcut: boolean;
  startedAt: number;
  config: ResolvedConfig;
  provider: ASRProvider;
  providerLink: ProviderLink;
  latestText: string;
  targetToken?: string;
  controller: AbortController;
  overlayOpen: boolean;
  escapeBound: boolean;
  finishTimer: ReturnType<typeof setTimeout> | null;
  maxDurationTimer: ReturnType<typeof setTimeout> | null;
}

type Activity =
  | { phase: "idle" }
  | { phase: "starting" | "finishing"; session: ActiveSession }
  | { phase: "listening" | "draining"; session: ActiveSession; micToken: string };

export interface SessionControllerOptions {
  state: ViewState;
  usage: UsageStore;
  sounds: SoundEffects;
  refreshUsage: () => void;
  invalidate: () => void;
  providerDeps?: ProviderDeps;
  readKey?: (engine: ResolvedConfig["engine"]) => string;
  now?: () => number;
}

export function createSessionController(opts: SessionControllerOptions) {
  const { state, usage, sounds, refreshUsage, invalidate } = opts;
  const now = opts.now ?? (() => Date.now());
  const readKey = opts.readKey ?? readApiKey;

  let activity: Activity = { phase: "idle" };
  let nextSessionID = 1;
  let lastTapAt = 0;

  const hud = createHudController(
    (pill) => {
      state.hudPill = pill;
    },
    () => activity.phase === "idle",
    invalidate,
  );

  const t = (en: string, zh: string) => (state.zh ? zh : en);
  const formatOutput = (text: string, config: ResolvedConfig) =>
    config.spaceBetweenCJKAndLatin ? applyCJKSpacing(text) : text;
  const isCurrent = (sessionID: number) =>
    activity.phase !== "idle" && activity.session.id === sessionID;

  function bindEscape(session: ActiveSession) {
    if (session.escapeBound) return;
    session.escapeBound = true;
    void $metrix.registerShortcut("Escape").catch(() => {
      session.escapeBound = false;
    });
  }

  function unbindEscape(session: ActiveSession) {
    if (!session.escapeBound) return;
    session.escapeBound = false;
    void $metrix.unregisterShortcut("Escape").catch(() => {});
  }

  function cleanupSession(session: ActiveSession, cancelMic: boolean) {
    if (session.finishTimer !== null) {
      clearTimeout(session.finishTimer);
      session.finishTimer = null;
    }
    if (session.maxDurationTimer !== null) {
      clearTimeout(session.maxDurationTimer);
      session.maxDurationTimer = null;
    }
    unbindEscape(session);
    if (cancelMic && "micToken" in activity && activity.session === session) {
      void $metrix.system("microphone.cancel", { token: activity.micToken }).catch(() => {});
    }
    if (session.targetToken) {
      const tok = session.targetToken;
      session.targetToken = undefined;
      releaseTarget(tok);
    }
    session.provider.onEvent = null;
    session.provider.close();
    session.providerLink = { kind: "finished" };
    state.levels = [];
    state.liveText = "";
    activity = { phase: "idle" };
  }

  function sendFinishInput(session: ActiveSession) {
    if (session.providerLink.kind !== "ready") return;
    session.providerLink = { kind: "finished" };
    session.provider.finishInput();
  }

  function armFinishTimeout(session: ActiveSession) {
    if (session.finishTimer !== null) return;
    const audioSeconds = Math.max(0, (now() - session.startedAt) / 1_000);
    session.finishTimer = setTimeout(() => {
      if (!isCurrent(session.id) || activity.phase !== "finishing") return;
      const text = session.latestText.trim();
      if (text) void completeSession(session, text, true);
      else abortSession(session, t("No response from server", "服务端未响应"));
    }, session.provider.finishTimeoutMs(audioSeconds));
  }

  async function completeSession(session: ActiveSession, rawText: string, partial = false) {
    if (!isCurrent(session.id)) return;
    const durationSeconds = Math.max(0, (now() - session.startedAt) / 1_000);
    const cleaned = formatOutput(rawText, session.config).trim();
    const targetToken = session.targetToken;
    session.targetToken = undefined;
    const { shortcut: viaShortcut, overlayOpen: showOverlay } = session;
    const { pressReturnAfterPaste: pressReturn, soundEffects: soundEnabled } = session.config;

    cleanupSession(session, false);

    if (!cleaned) {
      releaseTarget(targetToken);
      state.notice = t("No speech detected.", "未识别到语音。");
      if (showOverlay) hud.close();
      else invalidate();
      return;
    }

    const delivery = await deliverTranscript({
      text: cleaned,
      partial,
      viaShortcut,
      targetToken,
      insertion: state.insertion,
      pressReturn,
      zh: state.zh,
    });
    state.insertion = delivery.insertion;

    usage.record(cleaned.length, durationSeconds);
    refreshUsage();

    state.lastResult = { text: cleaned, status: delivery.status };
    state.notice = delivery.notice;
    sounds.play(partial ? "error" : "success", soundEnabled);
    hud.showPill(delivery.pill, showOverlay);
  }

  function abortSession(session: ActiveSession, errorMessage: string | null) {
    if (!isCurrent(session.id)) return;
    const { overlayOpen: showOverlay } = session;
    const { soundEffects: soundEnabled, engine } = session.config;
    session.controller.abort();
    cleanupSession(session, true);
    if (errorMessage) {
      const safeMessage = formatError(errorMessage, state.zh, readKey(engine));
      state.notice = safeMessage;
      sounds.play("error", soundEnabled);
      hud.showPill({ kind: "error", message: safeMessage }, showOverlay);
      if (session.shortcut && !showOverlay) $metrix.toast(safeMessage);
    } else {
      state.notice = "";
      if (showOverlay) hud.close();
      else invalidate();
    }
  }

  function finishEarly(session: ActiveSession, reason: string) {
    if (!isCurrent(session.id)) return;
    if (session.latestText.trim()) void completeSession(session, session.latestText, true);
    else abortSession(session, reason);
  }

  function handleASREvent(session: ActiveSession, event: ASREvent) {
    if (!isCurrent(session.id)) return;
    switch (event.type) {
      case "interim":
      case "definite": {
        session.latestText = event.text;
        state.liveText = formatOutput(event.text, session.config);
        invalidate();
        return;
      }
      case "final": {
        if (event.text) session.latestText = event.text;
        state.liveText = formatOutput(session.latestText, session.config);
        if (activity.phase === "finishing")
          void completeSession(session, session.latestText, false);
        else invalidate();
        return;
      }
      case "closed": {
        if (activity.phase === "finishing")
          void completeSession(session, session.latestText, false);
        else finishEarly(session, t("Connection closed", "连接已断开"));
        return;
      }
      case "error": {
        finishEarly(session, event.message);
      }
    }
  }

  function requestFinish() {
    if (activity.phase === "starting") {
      abortSession(activity.session, null);
      return;
    }
    if (activity.phase !== "listening") return;
    const { session, micToken } = activity;
    activity = { phase: "draining", session, micToken };
    invalidate();
    void $metrix.system("microphone.stop", { token: micToken }).catch(() => {
      if (isCurrent(session.id)) {
        finishEarly(session, t("Recording stopped unexpectedly", "录音意外中断"));
      }
    });
  }

  async function drainAudioLoop(session: ActiveSession, micToken: string) {
    try {
      while (true) {
        const frame = await $metrix.system("microphone.read", { token: micToken });
        if (session.controller.signal.aborted || !isCurrent(session.id)) return;
        if (!frame) break;
        const samples = new Float32Array(frame);
        state.levels = [...state.levels.slice(-14), rmsLevel(samples)];
        const pcm = float32ToInt16PCM(samples);
        if (session.providerLink.kind === "ready") {
          session.provider.sendAudio(pcm);
        } else if (session.providerLink.kind === "connecting") {
          session.providerLink.buffer.push(pcm);
        }
        invalidate();
      }
      if (!isCurrent(session.id)) return;
      activity = { phase: "finishing", session };
      invalidate();
      sendFinishInput(session);
      armFinishTimeout(session);
    } catch {
      if (session.controller.signal.aborted || !isCurrent(session.id)) return;
      finishEarly(session, t("Audio capture interrupted", "录音采集已中断"));
    }
  }

  function startSession(shortcut: boolean) {
    if (activity.phase !== "idle") return;
    if (!state.microphone) {
      const msg = t(
        "Allow microphone access in Privacy settings.",
        "请在隐私设置中允许麦克风权限。",
      );
      state.notice = msg;
      invalidate();
      if (shortcut) $metrix.toast(msg);
      return;
    }
    const config = state.config;
    const apiKey = readKey(config.engine);
    if (!apiKey) {
      const msg = t("Add an API key in Settings first.", "请先在设置中填写 API Key。");
      state.notice = msg;
      invalidate();
      if (shortcut) $metrix.toast(msg);
      return;
    }

    const provider = createProvider(
      {
        engine: config.engine,
        geminiModel: config.geminiModel,
        openaiModel: config.openaiModel,
        apiKey,
      },
      opts.providerDeps,
    );

    const session: ActiveSession = {
      id: nextSessionID++,
      shortcut,
      startedAt: now(),
      config,
      provider,
      providerLink: { kind: "connecting", buffer: [] },
      latestText: "",
      controller: new AbortController(),
      overlayOpen: false,
      escapeBound: false,
      finishTimer: null,
      maxDurationTimer: null,
    };

    provider.onEvent = (event) => handleASREvent(session, event);

    hud.clearPill();
    state.notice = "";
    state.liveText = "";
    state.levels = [];
    activity = { phase: "starting", session };
    invalidate();

    // Initiate gesture-bound host commands synchronously before the first await.
    const targetPromise =
      shortcut && canCaptureTarget(state.insertion)
        ? $metrix.system("input.captureTarget").catch(() => undefined)
        : undefined;

    const wantContext =
      shortcut &&
      state.inputContext &&
      config.sendWindowContext &&
      engineSupportsWindowContext(config.engine);
    const contextPromise = wantContext
      ? $metrix
          .system("input.captureContext", {
            includeScreenshot: config.includeScreenshot && engineSupportsScreenshot(config.engine),
          })
          .catch(() => ({ texts: [] as string[] }))
      : undefined;

    const baseMicArgs: MicrophoneStartOptions = {
      sampleRate: provider.sampleRate,
      ...(config.muteWhileRecording && state.muteAvailable ? { muteOutput: true } : {}),
    };
    const micArgs: MicrophoneStartOptions = config.microphoneId
      ? { ...baseMicArgs, deviceId: config.microphoneId }
      : baseMicArgs;
    const micPromise = $metrix.system("microphone.start", micArgs).catch((err) => {
      // If a picked microphone was unplugged, fall back cleanly to system default.
      if (config.microphoneId) return $metrix.system("microphone.start", baseMicArgs);
      throw err;
    });

    void runSessionStartup(session, micPromise, targetPromise, contextPromise);
  }

  async function runSessionStartup(
    session: ActiveSession,
    micPromise: Promise<string>,
    targetPromise: Promise<string | undefined> | undefined,
    contextPromise: Promise<InputContextResult> | undefined,
  ) {
    if (targetPromise) {
      void targetPromise.then((token) => {
        if (!token) return;
        if (session.controller.signal.aborted || !isCurrent(session.id)) releaseTarget(token);
        else session.targetToken = token;
      });
    }

    let micToken: string;
    try {
      micToken = await micPromise;
    } catch {
      if (session.controller.signal.aborted || !isCurrent(session.id)) return;
      abortSession(
        session,
        t(
          "Couldn’t start the microphone. Check system access.",
          "无法启动麦克风，请检查系统权限。",
        ),
      );
      return;
    }

    if (session.controller.signal.aborted || !isCurrent(session.id)) {
      void $metrix.system("microphone.cancel", { token: micToken }).catch(() => {});
      return;
    }

    activity = { phase: "listening", session, micToken };
    bindEscape(session);
    sounds.play("start", session.config.soundEffects);

    if (
      session.shortcut &&
      $metrix.overlay &&
      (await $metrix.caniuse("overlay.clickThrough").catch(() => false)) &&
      isCurrent(session.id)
    ) {
      session.overlayOpen = true;
      hud.open();
    }

    session.maxDurationTimer = setTimeout(() => {
      if (isCurrent(session.id) && activity.phase === "listening") requestFinish();
    }, MAX_RECORDING_MS);

    invalidate();

    // Start reading audio immediately while connecting the provider in parallel.
    void drainAudioLoop(session, micToken);

    const captured = contextPromise ? await contextPromise : { texts: [] };
    if (session.controller.signal.aborted || !isCurrent(session.id)) return;

    const context: CaptureContext = {
      texts: Array.isArray(captured.texts) ? captured.texts : [],
      imageDataURL: captured.imageDataURL,
      hotwords: session.config.hotwordFit.kept,
    };

    try {
      await session.provider.connect(context);
    } catch (err) {
      if (session.controller.signal.aborted || !isCurrent(session.id)) return;
      abortSession(
        session,
        err instanceof Error
          ? err.message
          : t("Failed to connect to speech engine", "连接语音引擎失败"),
      );
      return;
    }

    if (session.controller.signal.aborted || !isCurrent(session.id)) {
      session.provider.close();
      return;
    }

    const buffered = session.providerLink.kind === "connecting" ? session.providerLink.buffer : [];
    session.providerLink = { kind: "ready" };
    for (const chunk of buffered) {
      session.provider.sendAudio(chunk);
    }
    if (getPhase() === "finishing") {
      sendFinishInput(session);
    }
  }

  function getPhase(): SessionPhase {
    return activity.phase === "draining" ? "finishing" : activity.phase;
  }

  return {
    get phase(): SessionPhase {
      return getPhase();
    },
    get viaShortcut(): boolean {
      return activity.phase !== "idle" && activity.session.shortcut;
    },
    get streamsLive(): boolean {
      if (activity.phase !== "idle") return activity.session.provider.streamsLive;
      return engineStreamsLive(
        state.config.engine,
        state.config.geminiModel,
        state.config.openaiModel,
      );
    },
    toggleManual() {
      if (activity.phase === "idle") startSession(false);
      else if (activity.phase === "starting" || activity.phase === "listening") requestFinish();
    },
    finish() {
      requestFinish();
    },
    cancel() {
      if (activity.phase !== "idle") abortSession(activity.session, null);
    },
    onShortcutDown() {
      const mode = state.config.triggerMode;
      if (mode === "hold") {
        if (activity.phase === "idle") startSession(true);
        return;
      }
      if (mode === "tap") {
        if (activity.phase === "idle") startSession(true);
        else if (activity.phase === "starting" || activity.phase === "listening") requestFinish();
        return;
      }
      // Double-tap: two taps within 350 ms start; one tap finishes.
      if (activity.phase === "starting" || activity.phase === "listening") {
        lastTapAt = 0;
        requestFinish();
        return;
      }
      if (activity.phase !== "idle") return;
      const ts = now();
      if (lastTapAt > 0 && ts - lastTapAt <= DOUBLE_TAP_WINDOW_MS) {
        lastTapAt = 0;
        startSession(true);
      } else {
        lastTapAt = ts;
      }
    },
    onShortcutRelease() {
      if (
        state.config.triggerMode !== "hold" ||
        activity.phase === "idle" ||
        !activity.session.shortcut
      ) {
        return;
      }
      if (activity.phase === "starting") {
        abortSession(activity.session, null);
        return;
      }
      if (activity.phase !== "listening") return;
      if (now() - activity.session.startedAt < HOLD_MISFIRE_MS) {
        abortSession(activity.session, null);
      } else {
        requestFinish();
      }
    },
    interrupt(token?: string) {
      if (
        activity.phase !== "idle" &&
        (!token || ("micToken" in activity && activity.micToken === token))
      ) {
        finishEarly(activity.session, t("Recording interrupted", "录音已中断"));
      }
    },
    dispose() {
      if (activity.phase !== "idle") abortSession(activity.session, null);
      hud.dispose();
    },
  };
}
