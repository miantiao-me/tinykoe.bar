import {
  detectDoubaoPlan,
  type DoubaoPlan,
  type EngineId,
  type GeminiModel,
  type OpenAIModel,
} from "./providers/index.ts";
import { fitHotwords, parseHotwords, type HotwordBudgetFit } from "./token-estimate.ts";

export type TriggerMode = "hold" | "tap" | "double-tap";

export interface RawInputs {
  shortcut?: string;
  triggerMode?: string;
  engine?: string;
  geminiModel?: string;
  openaiModel?: string;
  sendWindowContext?: boolean;
  includeScreenshot?: boolean;
  hotwords?: string;
  spaceBetweenCJKAndLatin?: boolean;
  pressReturnAfterPaste?: boolean;
  soundEffects?: boolean;
  muteWhileRecording?: boolean;
}

export interface LocalOverrides {
  engine?: EngineId;
  geminiModel?: GeminiModel;
  openaiModel?: OpenAIModel;
  microphoneId?: string;
  microphoneName?: string;
}

export interface ResolvedConfig {
  shortcut: string;
  triggerMode: TriggerMode;
  engine: EngineId;
  geminiModel: GeminiModel;
  openaiModel: OpenAIModel;
  microphoneId: string;
  microphoneName: string;
  sendWindowContext: boolean;
  includeScreenshot: boolean;
  hotwordFit: HotwordBudgetFit;
  spaceBetweenCJKAndLatin: boolean;
  pressReturnAfterPaste: boolean;
  soundEffects: boolean;
  muteWhileRecording: boolean;
}

const OVERRIDES_KEY = "tinykoe.overrides.v1";
const ENGINES = new Set<string>(["gemini", "doubao", "openai"]);
const TRIGGER_MODES = new Set<string>(["hold", "tap", "double-tap"]);
const GEMINI_MODELS = new Set<string>(["gemini-transcribe-live-1", "gemini-transcribe-1"]);
const OPENAI_MODELS = new Set<string>(["gpt-live-transcribe", "gpt-transcribe"]);

let lastSavedOverrides: string | null = null;

export function normalizeEngine(value: unknown): EngineId {
  return typeof value === "string" && ENGINES.has(value) ? (value as EngineId) : "gemini";
}

export function normalizeTriggerMode(value: unknown): TriggerMode {
  return typeof value === "string" && TRIGGER_MODES.has(value) ? (value as TriggerMode) : "hold";
}

export function normalizeGeminiModel(value: unknown): GeminiModel {
  return typeof value === "string" && GEMINI_MODELS.has(value)
    ? (value as GeminiModel)
    : "gemini-transcribe-live-1";
}

export function normalizeOpenAIModel(value: unknown): OpenAIModel {
  return typeof value === "string" && OPENAI_MODELS.has(value)
    ? (value as OpenAIModel)
    : "gpt-live-transcribe";
}

export function loadLocalOverrides(): LocalOverrides {
  try {
    const raw = localStorage.getItem(OVERRIDES_KEY);
    if (!raw) {
      lastSavedOverrides = null;
      return {};
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: LocalOverrides = {};
    if (typeof parsed.engine === "string" && ENGINES.has(parsed.engine)) {
      out.engine = parsed.engine as EngineId;
    }
    if (typeof parsed.geminiModel === "string" && GEMINI_MODELS.has(parsed.geminiModel)) {
      out.geminiModel = parsed.geminiModel as GeminiModel;
    }
    if (typeof parsed.openaiModel === "string" && OPENAI_MODELS.has(parsed.openaiModel)) {
      out.openaiModel = parsed.openaiModel as OpenAIModel;
    }
    if (typeof parsed.microphoneId === "string") out.microphoneId = parsed.microphoneId;
    if (typeof parsed.microphoneName === "string") out.microphoneName = parsed.microphoneName;
    lastSavedOverrides = JSON.stringify(out);
    return out;
  } catch {
    lastSavedOverrides = null;
    return {};
  }
}

export function saveLocalOverrides(overrides: LocalOverrides) {
  const serialized = JSON.stringify(overrides);
  if (serialized === lastSavedOverrides) return;
  try {
    localStorage.setItem(OVERRIDES_KEY, serialized);
    lastSavedOverrides = serialized;
  } catch {
    /* Storage may be unavailable or full. */
  }
}

export function resolveConfig(inputs: RawInputs, overrides: LocalOverrides): ResolvedConfig {
  const hotwordsRaw = typeof inputs.hotwords === "string" ? inputs.hotwords : "";
  return {
    shortcut: typeof inputs.shortcut === "string" ? inputs.shortcut.trim() : "",
    triggerMode: normalizeTriggerMode(inputs.triggerMode),
    engine: overrides.engine ?? normalizeEngine(inputs.engine),
    geminiModel: overrides.geminiModel ?? normalizeGeminiModel(inputs.geminiModel),
    openaiModel: overrides.openaiModel ?? normalizeOpenAIModel(inputs.openaiModel),
    microphoneId: overrides.microphoneId ?? "",
    microphoneName: overrides.microphoneName ?? "",
    sendWindowContext: inputs.sendWindowContext !== false,
    includeScreenshot: inputs.includeScreenshot === true,
    hotwordFit: fitHotwords(parseHotwords(hotwordsRaw)),
    spaceBetweenCJKAndLatin: inputs.spaceBetweenCJKAndLatin !== false,
    pressReturnAfterPaste: inputs.pressReturnAfterPaste === true,
    soundEffects: inputs.soundEffects !== false,
    muteWhileRecording: inputs.muteWhileRecording === true,
  };
}

export function secretNameForEngine(engine: EngineId): string {
  switch (engine) {
    case "gemini":
      return "geminiApiKey";
    case "doubao":
      return "doubaoApiKey";
    case "openai":
      return "openaiApiKey";
  }
}

export function readApiKey(engine: EngineId): string {
  try {
    return $metrix.secret(secretNameForEngine(engine)).trim();
  } catch {
    return "";
  }
}

export function hasApiKey(engine: EngineId): boolean {
  return readApiKey(engine).length > 0;
}

export function currentDoubaoPlan(): DoubaoPlan | null {
  const key = readApiKey("doubao");
  return key ? detectDoubaoPlan(key) : null;
}
