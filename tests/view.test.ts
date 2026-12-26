import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { resolveConfig } from "../src/settings.ts";
import { detectZh, formatError, type Node } from "../src/ui.ts";
import { formatDayKey, UsageStore } from "../src/usage.ts";
import type { Actions, ViewState } from "../src/view-model.ts";
import { view } from "../src/view.ts";

beforeEach(() => {
  vi.stubGlobal("$metrix", { platform: "darwin" });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function walk(root: Node | null | undefined): Node[] {
  if (!root) return [];
  return [root, ...root.children.flatMap(walk)];
}

function visibleText(node: Node): string {
  return walk(node)
    .filter((n) => n.type === "Text" && typeof n.props.text === "string")
    .map((n) => String(n.props.text).trim())
    .filter(Boolean)
    .join(" ");
}

function collectUIViolations(root: Node | null | undefined): string[] {
  const issues: string[] = [];
  const nodes = walk(root);
  for (const node of nodes) {
    if (["Divider", "Toast", "PrimaryButton", "AlertDialog"].includes(node.type)) {
      issues.push(`disallowed native node: ${node.type}`);
    }
    for (const [k, v] of Object.entries(node.props)) {
      if (v === undefined) {
        issues.push(`${node.type} has explicit undefined prop "${k}"`);
      }
    }
    if (node.type !== "ButtonBase") continue;

    const label = typeof node.props.label === "string" ? node.props.label.trim() : "";
    if (!label) issues.push("ButtonBase missing label");
    if (node.props.focusRingColor !== "focus") {
      issues.push(`ButtonBase "${label}" missing focusRingColor="focus"`);
    }

    const disabled = node.props.disabled === true;
    if (disabled) {
      if (node.props.hover !== undefined) issues.push(`disabled "${label}" defines hover`);
      if (node.props.pressed !== undefined) issues.push(`disabled "${label}" defines pressed`);
      if (node.props.dimDisabled !== false)
        issues.push(`disabled "${label}" missing dimDisabled=false`);
    } else if (JSON.stringify(node.props.hover) === JSON.stringify(node.props.pressed)) {
      issues.push(`enabled "${label}" hover equals pressed`);
    }

    const text = visibleText(node);
    const hasIcon = walk(node).some((n) => n.type === "Icon");
    const tooltip = typeof node.props.tooltip === "string" ? node.props.tooltip.trim() : "";
    if (hasIcon && !text && !tooltip) {
      issues.push(`icon-only "${label}" missing tooltip`);
    }
    if (text && tooltip && tooltip === text) {
      issues.push(`button "${label}" duplicates text in tooltip`);
    }
  }
  return issues;
}

interface MenuItem {
  id?: string;
  icon?: string;
  separator?: boolean;
  items?: MenuItem[];
}

function collectTrayViolations(menu: MenuItem[]): string[] {
  const issues: string[] = [];
  for (const item of menu) {
    if (item.separator) continue;
    if (!item.id || !item.icon?.startsWith("ri:")) issues.push(`invalid menu item: ${item.id}`);
    if (item.items) issues.push(...collectTrayViolations(item.items));
  }
  if (menu.length === 0) issues.push("empty tray menu");
  if (menu[0]?.separator) issues.push("leading tray separator");
  if (menu.at(-1)?.separator) issues.push("trailing tray separator");
  for (let i = 1; i < menu.length; i++) {
    if (menu[i]?.separator && menu[i - 1]?.separator) {
      issues.push(`consecutive tray separators at ${i}`);
    }
  }
  return issues;
}

function createFixture(overrides: Partial<ViewState> = {}) {
  const usage = new UsageStore();
  const today = new Date("2026-12-20T09:00:00Z");
  usage.record(420, 48, today);
  const state: ViewState = {
    zh: false,
    tab: "dictate",
    config: resolveConfig(
      {
        shortcut: "RightAlt",
        triggerMode: "hold",
        engine: "gemini",
        hotwords: "TinyKoe\nMetrix.Bar\nVolcengine",
      },
      {},
    ),
    apiKeys: { gemini: true, doubao: true, openai: false },
    doubaoPlan: "agent-plan",
    microphone: true,
    insertion: "ready",
    inputContext: true,
    muteAvailable: true,
    shortcutError: false,
    devices: [{ id: "mic-1", name: "Studio Mic", isDefault: true }],
    phase: "idle",
    viaShortcut: false,
    streamsLive: true,
    levels: [0.1, 0.45, 0.72, 0.3],
    liveText: "",
    lastResult: null,
    notice: "",
    hudPill: null,
    test: { kind: "idle" },
    usageStats: usage.stats(today),
    heatmap: usage.heatmap(today),
    selectedDayKey: formatDayKey(today),
    confirmClearUsage: false,
    ...overrides,
  };
  const askClearUsage = vi.fn<Actions["askClearUsage"]>();
  const actions: Actions = {
    setTab: vi.fn<Actions["setTab"]>(),
    toggleRecord: vi.fn<Actions["toggleRecord"]>(),
    finishRecord: vi.fn<Actions["finishRecord"]>(),
    cancelRecord: vi.fn<Actions["cancelRecord"]>(),
    selectEngine: vi.fn<Actions["selectEngine"]>(),
    selectGeminiModel: vi.fn<Actions["selectGeminiModel"]>(),
    selectOpenAIModel: vi.fn<Actions["selectOpenAIModel"]>(),
    selectMicrophone: vi.fn<Actions["selectMicrophone"]>(),
    testProvider: vi.fn<Actions["testProvider"]>(),
    copyLastResult: vi.fn<Actions["copyLastResult"]>(),
    clearLastResult: vi.fn<Actions["clearLastResult"]>(),
    clearNotice: vi.fn<Actions["clearNotice"]>(),
    selectDay: vi.fn<Actions["selectDay"]>(),
    askClearUsage,
    confirmClearUsage: vi.fn<Actions["confirmClearUsage"]>(),
    openSettings: vi.fn<Actions["openSettings"]>(),
    openAccessibility: vi.fn<Actions["openAccessibility"]>(),
    openScreenRecording: vi.fn<Actions["openScreenRecording"]>(),
  };
  return { state, actions, askClearUsage };
}

test("all panels, tabs, and overlay states satisfy UI & tooltip contracts in light/dark and EN/zh", () => {
  const scenarios: Array<Partial<ViewState>> = [
    // Setup / missing key + missing mic + dismissible notice banner
    {
      apiKeys: { gemini: false, doubao: false, openai: false },
      microphone: false,
      notice: "Allow microphone access in Privacy settings.",
    },
    { config: resolveConfig({}, { microphoneId: "offline" }) },
    // Populated dictate + lastResult
    { lastResult: { text: "Hello TinyKoe 世界", status: "pasted" } },
    // Listening with live captions + HUD
    { phase: "listening", viaShortcut: true, liveText: "Testing live dictation" },
    // Finishing upload model
    { phase: "finishing", streamsLive: false, liveText: "" },
    // HUD completion pills
    { hudPill: { kind: "pasted", message: "Pasted" } },
    { hudPill: { kind: "error", message: "Connection timed out" } },
    // Provider tabs: Gemini, Doubao, OpenAI + test feedback + over-budget hotwords
    {
      tab: "provider",
      test: { kind: "ok", engine: "gemini", detail: "Connected (gemini-transcribe-live-1)" },
    },
    {
      tab: "provider",
      config: resolveConfig(
        {
          engine: "doubao",
          includeScreenshot: true,
          hotwords: Array.from({ length: 60 }, (_, i) => `CustomTerm${i}`).join("\n"),
        },
        {},
      ),
      test: { kind: "error", engine: "doubao", message: "API key rejected (HTTP 401)" },
    },
    {
      tab: "provider",
      config: resolveConfig({ engine: "openai" }, {}),
    },
    // Integrated usage heatmap + clear confirmation dialog on home view
    { tab: "dictate", confirmClearUsage: true },
  ];

  const allIssues: string[] = [];
  for (const zh of [false, true]) {
    for (const dark of [false, true]) {
      for (const scenario of scenarios) {
        const { state, actions } = createFixture({ ...scenario, zh });
        const rendered = view(state, actions, dark);
        expect(rendered.panel.props.safeArea).toBeUndefined();
        expect(rendered.panel.children[0]).toMatchObject({
          type: "Column",
          props: { safeArea: true },
        });
        for (const node of walk(rendered.panel)) {
          if (node.type === "Text" && Number(node.props.fontSize) < 11) {
            allIssues.push(`undersized text: ${String(node.props.text)}`);
          }
        }
        allIssues.push(
          ...collectUIViolations(rendered.panel),
          ...collectUIViolations(rendered.overlay),
          ...collectTrayViolations(rendered.tray.menu),
        );
      }
    }
  }
  expect(allIssues).toEqual([]);
});

test("narrow panels keep settings and all 53 weeks accessible across languages and themes", () => {
  for (const zh of [false, true]) {
    for (const dark of [false, true]) {
      const { state, actions } = createFixture({ zh });
      const openSettings = vi.spyOn(actions, "openSettings");
      for (const [width, gridWidth] of [
        [440, 370],
        [320, 264],
        [375, 317],
        [440, 370],
      ]) {
        const panel = view(state, actions, dark, width).panel;
        const nodes = walk(panel);
        const settings = nodes.find((n) => n.props.label === (zh ? "设置" : "Settings"));
        expect(settings).toBeDefined();
        (settings!.props.onClick as () => void)();
        expect(openSettings).toHaveBeenCalledWith("inputs");
        expect(visibleText(panel).includes("TinyKoe")).toBe(width >= 380);
        const grid = nodes.find((n) => n.type === "Row" && n.children.length === 53);
        expect(Number(grid?.props.width)).toBeLessThanOrEqual(width - 52);
        expect(grid?.children.every((week) => week.children.length === 7)).toBe(true);
        expect(grid?.props.width).toBe(gridWidth);
        const months = nodes.find(
          (n) => n.type === "Row" && n.props.width === gridWidth && n !== grid,
        );
        expect(visibleText(months!)).toBe(
          zh ? "1月 3月 5月 7月 9月 11月" : "Jan Mar May Jul Sep Nov",
        );
        expect(panel.children[0]).toMatchObject({ props: { maxHeight: 500 } });
        const scroll = nodes.find((n) => n.type === "Scroll" && n.props.key === "dictate-scroll");
        expect(scroll?.props.minHeight).toBe(0);
        const content = walk(scroll);
        const date = content.find(
          (n) => n.type === "Text" && String(n.props.text).startsWith(state.selectedDayKey),
        );
        expect(date?.props).toMatchObject({ wrap: true, fillWidth: true });
        const legend = content.findIndex((n) => n.props.text === (zh ? "少" : "Less"));
        expect(legend).toBeGreaterThan(0);
        expect(legend).toBeLessThan(content.indexOf(grid!));
        expect(content.indexOf(date!)).toBeGreaterThan(content.indexOf(grid!));
        expect(visibleText(scroll!).includes(zh ? "录音" : "Record")).toBe(false);
      }
    }
  }
});

test("clear usage confirmation dialog defaults focus to Cancel and closes on Escape", () => {
  const { state, actions, askClearUsage } = createFixture({
    tab: "dictate",
    confirmClearUsage: true,
    zh: true,
  });
  const rendered = view(state, actions, false);
  const dialog = walk(rendered.panel).find((n) => n.type === "DialogBase");
  expect(dialog).toBeDefined();

  const panelPart = walk(dialog).find((n) => n.type === "Part" && n.props.name === "panel");
  expect(panelPart?.props.role).toBe("alertDialog");

  const buttons = walk(dialog).filter((n) => n.type === "ButtonBase");
  expect(buttons).toHaveLength(2);
  expect(buttons[0]?.props.label).toBe("取消");
  expect(buttons[0]?.props.autoFocus).toBe(true);
  expect(buttons[1]?.props.label).toBe("清空");

  const shortcuts = panelPart?.props.shortcuts as Record<string, () => void>;
  shortcuts.Escape();
  expect(askClearUsage).toHaveBeenCalledWith(false);
});

test("same worker preserves tab and state across light -> dark -> light theme round-trip", async () => {
  vi.resetModules();
  let isDark = false;
  const listeners = new Set<() => void>();
  const stored = new Map<string, string>();
  stored.set("tinykoe.overrides.v1", "{not valid json");
  stored.set("tinykoe.usage.v1", "{broken");

  vi.stubGlobal("localStorage", {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => stored.set(k, v),
    removeItem: (k: string) => stored.delete(k),
  });
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return isDark;
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  const invalidate = vi.fn<() => void>();
  vi.stubGlobal("$metrix", {
    platform: "darwin",
    caniuse: async () => true,
    system: async (cmd: string) => {
      if (cmd === "app.locale") return "zh_CN.UTF-8";
      if (cmd === "microphone.devices") return [];
      return "granted";
    },
    secret: () => "AIza-test",
    invalidate,
    toast: vi.fn<() => void>(),
    registerHoldShortcut: async () => {},
    unregisterShortcut: async () => {},
  });

  const board = await import("../src/index.ts");
  await board.scheduled({ inputs: { engine: "gemini" }, reason: "initial" });
  await board.event("lifecycle", { type: "start" });

  // Switch to Provider tab in light theme
  const providerTab = walk(board.render().panel).find(
    (n) => n.type === "ButtonBase" && n.props.label === "引擎",
  );
  expect(providerTab).toBeDefined();
  const onClick = providerTab!.props.onClick as () => void;
  onClick();

  const lightBefore = board.render().panel;
  expect(lightBefore.props.theme).toBe("light");
  expect(JSON.stringify(lightBefore)).toContain("热词与上下文");

  // Flip to dark in the same worker
  isDark = true;
  for (const fn of listeners) fn();
  const darkTree = board.render().panel;
  expect(darkTree.props.theme).toBe("dark");
  expect(JSON.stringify(darkTree)).toContain("热词与上下文");

  // Flip back to light and verify full state preservation
  isDark = false;
  for (const fn of listeners) fn();
  const lightAfter = board.render().panel;
  expect(lightAfter.props.theme).toBe("light");
  expect(JSON.stringify(lightAfter)).toBe(JSON.stringify(lightBefore));

  await board.event("lifecycle", { type: "stop" });
});

test("detectZh handles locale separators and encoding suffixes, and formatError redacts secrets", () => {
  expect(detectZh("zh")).toBe(true);
  expect(detectZh("zh-Hans")).toBe(true);
  expect(detectZh("zh_CN.UTF-8")).toBe(true);
  expect(detectZh("zh-SG")).toBe(true);
  expect(detectZh("zh-Hant")).toBe(false);
  expect(detectZh("en-US")).toBe(false);
  expect(detectZh(undefined)).toBe(false);

  expect(formatError("Missing API key", true)).toBe("未配置 API Key");
  expect(formatError("Connection timed out", true)).toBe("连接超时，请检查网络或代理设置");
  expect(
    formatError(
      "Request failed for https://example.com?key=AIzaSecret12345 with Bearer sk-topsecret999",
      false,
      "AIzaSecret12345",
    ),
  ).toBe("Request failed for https://example.com?key=[redacted] with Bearer [redacted]");
});

test("dictate shortcut strip and footer accurately reflect triggerMode and return-after-paste", () => {
  const { state, actions } = createFixture({
    config: resolveConfig(
      {
        shortcut: "RightAlt",
        triggerMode: "double-tap",
        spaceBetweenCJKAndLatin: false,
        pressReturnAfterPaste: true,
      },
      {},
    ),
  });
  const text = JSON.stringify(view(state, actions, false).panel);
  expect(text).toContain("Double-tap · Esc to cancel");
  expect(text).toContain("Return after paste");
  expect(text).toContain("Zero transcript storage");

  // Provider view omits the dictation footer
  const providerTree = JSON.stringify(view({ ...state, tab: "provider" }, actions, false).panel);
  expect(providerTree).not.toContain("Zero transcript storage");
});
