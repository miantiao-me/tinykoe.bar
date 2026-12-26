import { queryInsertionStatus } from "./delivery.ts";
import {
  createProvider,
  detectDoubaoPlan,
  verifyProvider,
  type EngineId,
  type GeminiModel,
  type OpenAIModel,
} from "./providers/index.ts";
import { createSessionController } from "./session.ts";
import {
  currentDoubaoPlan,
  hasApiKey,
  loadLocalOverrides,
  readApiKey,
  resolveConfig,
  saveLocalOverrides,
  type LocalOverrides,
  type RawInputs,
  type TriggerMode,
} from "./settings.ts";
import { SoundEffects } from "./sounds.ts";
import { detectZh, formatError } from "./ui.ts";
import { formatDayKey, UsageStore } from "./usage.ts";
import type { Actions, ViewState } from "./view-model.ts";
import { view } from "./view.ts";

const scheme = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
const invalidate = () => $metrix.invalidate();

const usage = new UsageStore();
const sounds = new SoundEffects();

let rawInputs: RawInputs = {};
let overrides: LocalOverrides = {};
let live = false;
let registeredKey = "";
let registeredMode: TriggerMode = "hold";
let shortcutTask = Promise.resolve();
let testSeq = 0;

function initialZh(): boolean {
  if (typeof navigator === "undefined") return false;
  const preferred =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages[0]
      : navigator.language;
  return detectZh(preferred);
}

function makeInitialState(): ViewState {
  const initialStats = usage.stats();
  const initialHeatmap = usage.heatmap();
  return {
    get phase() {
      return controller.phase;
    },
    get viaShortcut() {
      return controller.viaShortcut;
    },
    get streamsLive() {
      return controller.streamsLive;
    },
    zh: initialZh(),
    tab: "dictate",
    config: resolveConfig(rawInputs, overrides),
    apiKeys: { gemini: false, doubao: false, openai: false },
    doubaoPlan: null,
    microphone: false,
    insertion: "disabled",
    inputContext: false,
    muteAvailable: false,
    shortcutError: false,
    devices: [],
    levels: [],
    liveText: "",
    lastResult: null,
    notice: "",
    hudPill: null,
    test: { kind: "idle" },
    usageStats: initialStats,
    heatmap: initialHeatmap,
    selectedDayKey: formatDayKey(new Date()),
    confirmClearUsage: false,
  };
}

const state = makeInitialState();

function refreshUsage() {
  state.usageStats = usage.stats();
  state.heatmap = usage.heatmap();
}

function refreshSecrets() {
  state.apiKeys = {
    gemini: hasApiKey("gemini"),
    doubao: hasApiKey("doubao"),
    openai: hasApiKey("openai"),
  };
  state.doubaoPlan = currentDoubaoPlan();
}

function syncConfig() {
  state.config = resolveConfig(rawInputs, overrides);
}

const controller = createSessionController({
  state,
  usage,
  sounds,
  refreshUsage,
  invalidate,
});

async function refreshDevices() {
  if (!state.microphone) {
    state.devices = [];
    return;
  }
  const list = await $metrix.system("microphone.devices").catch(() => []);
  state.devices = Array.isArray(list)
    ? list
        .filter((d) => d.kind === "microphone")
        .map((d) => ({ id: d.id, name: d.name, isDefault: d.default }))
    : [];
}

async function refreshCapabilities() {
  const [mic, insertion, ctx, mute] = await Promise.all([
    $metrix.caniuse("microphone.start").catch(() => false),
    queryInsertionStatus(),
    $metrix.caniuse("input.captureContext").catch(() => false),
    $metrix.caniuse("microphone.muteOutput").catch(() => false),
  ]);
  if (!live) return;
  state.microphone = mic;
  state.insertion = insertion;
  state.inputContext = ctx;
  state.muteAvailable = mute;
  refreshSecrets();
  await refreshDevices();
  if (live) invalidate();
}

function syncShortcut() {
  shortcutTask = shortcutTask.then(applyShortcut);
  return shortcutTask;
}

async function applyShortcut() {
  const wantedKey = live ? state.config.shortcut : "";
  const wantedMode = state.config.triggerMode;
  const hadError = state.shortcutError;
  state.shortcutError = false;

  if (registeredKey === wantedKey && registeredMode === wantedMode) {
    if (hadError) invalidate();
    return;
  }
  if (registeredKey) {
    await $metrix.unregisterShortcut(registeredKey).catch(() => {});
    registeredKey = "";
  }
  if (!wantedKey) {
    if (hadError) invalidate();
    return;
  }
  try {
    if (wantedMode === "hold") {
      await $metrix.registerHoldShortcut(wantedKey);
    } else {
      await $metrix.registerShortcut(wantedKey);
    }
    registeredKey = wantedKey;
    registeredMode = wantedMode;
  } catch {
    state.shortcutError = true;
  }
  if (live) invalidate();
}

async function runProviderTest() {
  const engine = state.config.engine;
  const apiKey = readApiKey(engine);
  if (!apiKey) {
    state.test = {
      kind: "error",
      engine,
      message: state.zh ? "请先填写 API Key" : "API key is missing",
    };
    invalidate();
    return;
  }
  const id = ++testSeq;
  state.test = { kind: "testing", engine };
  invalidate();

  const provider = createProvider({
    engine,
    geminiModel: state.config.geminiModel,
    openaiModel: state.config.openaiModel,
    apiKey,
  });

  try {
    await verifyProvider(provider, 10_000);
    if (!live || id !== testSeq) return;
    const detail =
      engine === "doubao"
        ? state.zh
          ? `连接成功（${detectDoubaoPlan(apiKey) === "agent-plan" ? "Agent Plan" : "按量付费"}）`
          : `Connected (${detectDoubaoPlan(apiKey) === "agent-plan" ? "Agent Plan" : "Pay-as-you-go"})`
        : state.zh
          ? `连接成功（${engine === "gemini" ? state.config.geminiModel : state.config.openaiModel}）`
          : `Connected (${engine === "gemini" ? state.config.geminiModel : state.config.openaiModel})`;
    state.test = { kind: "ok", engine, detail };
  } catch (err) {
    if (!live || id !== testSeq) return;
    state.test = {
      kind: "error",
      engine,
      message: formatError(err instanceof Error ? err.message : String(err), state.zh, apiKey),
    };
  }
  invalidate();
}

const actions: Actions = {
  setTab(tab) {
    state.tab = tab;
    if (tab === "dictate") refreshUsage();
    invalidate();
  },
  toggleRecord() {
    controller.toggleManual();
  },
  finishRecord() {
    controller.finish();
  },
  cancelRecord() {
    controller.cancel();
  },
  selectEngine(engine: EngineId) {
    if (state.config.engine === engine) return;
    overrides = { ...overrides, engine };
    saveLocalOverrides(overrides);
    syncConfig();
    state.test = { kind: "idle" };
    invalidate();
  },
  selectGeminiModel(model: GeminiModel) {
    if (state.config.geminiModel === model) return;
    overrides = { ...overrides, geminiModel: model };
    saveLocalOverrides(overrides);
    syncConfig();
    state.test = { kind: "idle" };
    invalidate();
  },
  selectOpenAIModel(model: OpenAIModel) {
    if (state.config.openaiModel === model) return;
    overrides = { ...overrides, openaiModel: model };
    saveLocalOverrides(overrides);
    syncConfig();
    state.test = { kind: "idle" };
    invalidate();
  },
  selectMicrophone(id: string, name: string) {
    if (state.config.microphoneId === id && state.config.microphoneName === name) return;
    overrides = { ...overrides, microphoneId: id, microphoneName: name };
    saveLocalOverrides(overrides);
    syncConfig();
    invalidate();
  },
  testProvider() {
    void runProviderTest();
  },
  copyLastResult() {
    const text = state.lastResult?.text;
    if (!text) return;
    void navigator.clipboard.writeText(text).then(
      () => $metrix.toast(state.zh ? "已复制" : "Copied"),
      () => $metrix.toast(state.zh ? "复制失败" : "Couldn’t copy text"),
    );
  },
  clearLastResult() {
    state.lastResult = null;
    state.notice = "";
    invalidate();
  },
  clearNotice() {
    state.notice = "";
    invalidate();
  },
  selectDay(key: string) {
    state.selectedDayKey = key;
    invalidate();
  },
  askClearUsage(open: boolean) {
    state.confirmClearUsage = open;
    invalidate();
  },
  confirmClearUsage() {
    usage.clear();
    refreshUsage();
    state.confirmClearUsage = false;
    invalidate();
  },
  openSettings(section) {
    void $metrix.settings
      .open({ section })
      .catch(() => $metrix.toast(state.zh ? "无法打开设置" : "Couldn’t open settings"));
  },
  openAccessibility() {
    void $metrix.settings
      .openSystemPermission("accessibility")
      .catch(() => actions.openSettings("privacy"));
  },
  openScreenRecording() {
    void $metrix.settings
      .openSystemPermission("screen-recording")
      .catch(() => actions.openSettings("privacy"));
  },
};

async function start() {
  live = true;
  scheme?.addEventListener("change", invalidate);
  const locale = await $metrix.system("app.locale").catch(() => navigator.language);
  if (!live) return;
  const nextZh = detectZh(locale);
  if (nextZh !== state.zh) {
    state.zh = nextZh;
    invalidate();
  }
  overrides = loadLocalOverrides();
  usage.restore();
  refreshUsage();
  syncConfig();
  await Promise.all([refreshCapabilities(), syncShortcut()]);
}

interface EventPayload {
  type?: string;
  accelerator?: string;
  kind?: string;
  granted?: boolean;
  token?: string;
  inputs?: RawInputs;
}

export function scheduled(env: { inputs: RawInputs; reason: string }) {
  const prevInputs = rawInputs;
  rawInputs = env.inputs ?? {};
  if (env.reason === "inputs-changed") {
    controller.cancel();
    state.test = { kind: "idle" };
    state.notice = "";
    // Explicit edits in Settings supersede previous quick-switch overrides.
    let changed = false;
    if (prevInputs.engine !== rawInputs.engine && overrides.engine) {
      delete overrides.engine;
      changed = true;
    }
    if (prevInputs.geminiModel !== rawInputs.geminiModel && overrides.geminiModel) {
      delete overrides.geminiModel;
      changed = true;
    }
    if (prevInputs.openaiModel !== rawInputs.openaiModel && overrides.openaiModel) {
      delete overrides.openaiModel;
      changed = true;
    }
    if (changed) saveLocalOverrides(overrides);
  }
  syncConfig();
  refreshSecrets();
  if (live) {
    invalidate();
    return syncShortcut();
  }
}

export function event(name: string, payload: EventPayload | string = {}) {
  if (typeof payload === "string") return;

  switch (name) {
    case "lifecycle":
      if (payload.type === "start") return start();
      if (payload.type === "expand") {
        refreshUsage();
        return refreshCapabilities();
      }
      if (payload.type === "stop") {
        live = false;
        scheme?.removeEventListener("change", invalidate);
        controller.dispose();
        sounds.dispose();
        return syncShortcut();
      }
      return;
    case "inputs-changed":
      if (payload.inputs) return scheduled({ inputs: payload.inputs, reason: name });
      return;
    case "shortcut":
      if (!live) return;
      if (payload.accelerator === "Escape") {
        controller.cancel();
        return;
      }
      if (registeredKey && payload.accelerator === registeredKey) {
        controller.onShortcutDown();
      }
      return;
    case "shortcut-release":
      if (live && registeredKey && payload.accelerator === registeredKey) {
        controller.onShortcutRelease();
      }
      return;
    case "inputPermission":
      if (payload.kind === "microphone" && !payload.granted) controller.interrupt();
      if (payload.kind === "text-input" && !payload.granted) state.insertion = "disabled";
      if (payload.kind === "input-context" && !payload.granted) state.inputContext = false;
      return refreshCapabilities();
    case "system":
      if (payload.type === "microphone.interrupted") controller.interrupt(payload.token);
      return;
  }
}

export function render(env: { viewport?: { width: number } } = {}) {
  return view(state, actions, scheme?.matches ?? false, env.viewport?.width);
}

export default { scheduled, event, render };
