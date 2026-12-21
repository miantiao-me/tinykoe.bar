import type { DoubaoPlan, EngineId, GeminiModel, OpenAIModel } from "./providers/index.ts";
import type { ResolvedConfig } from "./settings.ts";
import type { HeatmapGrid, UsageStats } from "./usage.ts";

export type SessionPhase = "idle" | "starting" | "listening" | "finishing";

export type TabId = "dictate" | "provider";

export type DeliveryStatus = "pasted" | "copied" | "partial-pasted" | "partial-copied";

export interface LastResult {
  text: string;
  status: DeliveryStatus;
}

export interface HudPill {
  kind: DeliveryStatus | "error";
  message: string;
}

export type TestState =
  | { kind: "idle" }
  | { kind: "testing"; engine: EngineId }
  | { kind: "ok"; engine: EngineId; detail: string }
  | { kind: "error"; engine: EngineId; message: string };

export interface MicDeviceItem {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface ViewState {
  readonly phase: SessionPhase;
  readonly viaShortcut: boolean;
  readonly streamsLive: boolean;
  zh: boolean;
  tab: TabId;
  config: ResolvedConfig;
  apiKeys: Record<EngineId, boolean>;
  doubaoPlan: DoubaoPlan | null;
  microphone: boolean;
  insertion: "ready" | "disabled" | "needsAccess" | "unsupported";
  inputContext: boolean;
  muteAvailable: boolean;
  shortcutError: boolean;
  devices: MicDeviceItem[];
  levels: number[];
  liveText: string;
  lastResult: LastResult | null;
  notice: string;
  hudPill: HudPill | null;
  test: TestState;
  usageStats: UsageStats;
  heatmap: HeatmapGrid;
  selectedDayKey: string;
  confirmClearUsage: boolean;
}

export interface Actions {
  setTab(tab: TabId): void;
  toggleRecord(): void;
  finishRecord(): void;
  cancelRecord(): void;
  selectEngine(engine: EngineId): void;
  selectGeminiModel(model: GeminiModel): void;
  selectOpenAIModel(model: OpenAIModel): void;
  selectMicrophone(id: string, name: string): void;
  testProvider(): void;
  copyLastResult(): void;
  clearLastResult(): void;
  clearNotice(): void;
  selectDay(key: string): void;
  askClearUsage(open: boolean): void;
  confirmClearUsage(): void;
  openSettings(section: "inputs" | "privacy"): void;
  openAccessibility(): void;
  openScreenRecording(): void;
}
