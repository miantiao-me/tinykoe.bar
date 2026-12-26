import {
  clamp01,
  engineLabel,
  formatShortcutLabel,
  h,
  icon,
  line,
  plural,
  row,
  text,
  theme,
  translate,
  triggerModeLabel,
} from "./ui.ts";
import type { Actions, ViewState } from "./view-model.ts";

export function levelMeter(state: ViewState, bars = 15) {
  const percent = Math.round(clamp01(state.levels.at(-1) ?? 0) * 100);
  const label = translate(state.zh)(`Microphone level ${percent}%`, `麦克风音量 ${percent}%`);
  return row(
    { gap: 2.5, height: 22, shrink: 0, label },
    ...Array.from({ length: bars }, (_, index) => {
      const value = clamp01(state.levels.at(index - bars) ?? 0);
      return h("Box", {
        width: 3,
        height: 4 + Math.round(value * 18),
        radius: 1.5,
        background: value > 0.02 ? "accent" : "accent/40",
      });
    }),
  );
}

function hudActionButton(label: string, iconName: string, primary: boolean, onClick: () => void) {
  return h(
    "ButtonBase",
    {
      inputRegion: true,
      cursor: "pointer",
      focusRingColor: "focus",
      label,
      tooltip: label,
      width: 24,
      height: 24,
      radius: 12,
      background: primary ? "accent" : "text/12",
      hover: { background: primary ? "accentHover" : "text/22" },
      pressed: { background: primary ? "accentPressed" : "text/30" },
      onClick,
    },
    icon(iconName, 14, primary ? "accentText" : "textMuted"),
  );
}

function phaseStatusLabel(state: ViewState, hudCompact = false): string {
  const t = translate(state.zh);
  if (state.phase === "starting") return t("Starting…", "正在启动…");
  if (state.phase === "finishing") {
    return hudCompact ? t("Finishing…", "正在收尾…") : t("Transcribing…", "正在识别…");
  }
  return state.viaShortcut && state.config.triggerMode === "hold"
    ? t("Release to finish", "松开结束")
    : t("Listening", "录音中");
}

export function overlayView(state: ViewState, actions: Actions) {
  const t = translate(state.zh);
  const { phase, hudPill } = state;

  if (phase === "idle" && !hudPill) return null;

  let pillContent;
  if (hudPill) {
    const iconName =
      hudPill.kind === "pasted"
        ? "check-line"
        : hudPill.kind === "copied"
          ? "file-copy-line"
          : hudPill.kind === "error"
            ? "error-warning-line"
            : "alert-line";
    const color =
      hudPill.kind === "pasted"
        ? "success"
        : hudPill.kind === "copied"
          ? "text"
          : hudPill.kind === "error"
            ? "danger"
            : "warning";
    pillContent = row(
      { gap: 7, padding: [2, 4] },
      icon(iconName, 16, color),
      text(hudPill.message, {
        fontSize: 13,
        fontWeight: 600,
        textColor: color,
        wrap: true,
        maxWidth: 420,
      }),
    );
  } else if (phase === "finishing" && !state.liveText) {
    pillContent = row(
      { gap: 8, padding: [2, 4] },
      h("Spinner", { width: 15, height: 15, textColor: "accent" }),
      text(t("Transcribing…", "正在识别…"), { fontSize: 13, fontWeight: 600, textColor: "text" }),
    );
  } else {
    const showSpinner = phase === "starting" || phase === "finishing";

    pillContent = h(
      "Column",
      { alignItems: "center", gap: 8, minWidth: 0, maxWidth: 520 },
      !!state.liveText &&
        h(
          "Scroll",
          { key: "hud-live-text", followEnd: true, maxHeight: 112, minHeight: 0, shrink: 1 },
          text(state.liveText, {
            fontSize: 16,
            lineHeight: 1.45,
            fontWeight: 500,
            textColor: "text",
            wrap: true,
          }),
        ),
      row(
        { gap: 10, alignItems: "center", justify: "center" },
        hudActionButton(t("Cancel dictation", "取消听写"), "close-line", false, () =>
          actions.cancelRecord(),
        ),
        showSpinner
          ? row(
              { gap: 7, paddingRight: 4 },
              h("Spinner", { width: 14, height: 14, textColor: "accent" }),
              text(phaseStatusLabel(state, true), {
                fontSize: 12.5,
                fontWeight: 600,
                textColor: "text",
              }),
            )
          : levelMeter(state, 15),
        phase === "listening" &&
          hudActionButton(t("Finish dictation", "结束听写"), "check-line", true, () =>
            actions.finishRecord(),
          ),
      ),
    );
  }

  return h(
    "Column",
    {
      fill: true,
      justify: "end",
      alignItems: "center",
      padding: [24, 16, 72, 16],
      ignoreInput: true,
    },
    h(
      "Themed",
      {
        ...theme(true),
        background: "#11151AF2",
        radius: 22,
        border: [1, "#FFFFFF1C"],
        padding: [10, 14],
        minWidth: 140,
        maxWidth: 560,
        minHeight: 0,
        shrink: 1,
        alignItems: "center",
      },
      pillContent,
    ),
  );
}

export function trayView(state: ViewState, actions: Actions) {
  const t = translate(state.zh);
  const active = state.phase === "starting" || state.phase === "listening";
  const busy = state.phase === "finishing";

  const shortcutInfo = state.config.shortcut
    ? `${formatShortcutLabel(state.config.shortcut, state.zh)} · ${triggerModeLabel(state.config.triggerMode, state.zh)}`
    : t("No shortcut set", "未设置快捷键");

  const statsSummary = state.zh
    ? `今日 ${state.usageStats.todayChars.toLocaleString()} 字 · 连续 ${state.usageStats.streakDays} 天`
    : `Today ${plural(state.usageStats.todayChars, "char")} · ${state.usageStats.streakDays}d streak`;

  const pickedID = state.config.microphoneId;
  const pickedName = state.config.microphoneName;
  const connected = state.devices.some((d) => d.id === pickedID);

  const micItems = [
    {
      id: "mic-default",
      icon: "ri:mic-line",
      label: t("System Default", "系统默认"),
      radio: true,
      checked: pickedID === "",
      onClick: () => actions.selectMicrophone("", ""),
    },
    ...(pickedID && !connected
      ? [
          {
            id: `mic-offline-${pickedID}`,
            icon: "ri:mic-off-line",
            label: `${pickedName || pickedID} ${t("(not connected)", "（未连接）")}`,
            radio: true,
            checked: true,
            disabled: true,
          },
        ]
      : []),
    ...state.devices.map((device) => ({
      id: `mic-${device.id}`,
      icon: "ri:mic-line",
      label: device.isDefault ? `${device.name} ${t("(Default)", "（默认）")}` : device.name,
      radio: true,
      checked: pickedID === device.id,
      onClick: () => actions.selectMicrophone(device.id, device.name),
    })),
  ];

  return {
    icon: active ? "ri:record-circle-fill" : busy ? "ri:loader-4-line" : "ri:voiceprint-line",
    tooltip: active
      ? t("TinyKoe · Listening", "TinyKoe · 录音中")
      : busy
        ? t("TinyKoe · Finishing", "TinyKoe · 识别中")
        : `TinyKoe · ${engineLabel(state.config.engine, state.zh)}`,
    hideDefaultRefresh: true,
    menu: [
      {
        id: "toggle-dictation",
        label: active ? t("Stop Dictation", "停止听写") : t("Start Dictation", "开始听写"),
        icon: active ? "ri:stop-circle-line" : "ri:mic-line",
        disabled: busy,
        onClick: () => actions.toggleRecord(),
      },
      { separator: true },
      {
        id: "shortcut-summary",
        icon: "ri:keyboard-line",
        label: shortcutInfo,
        disabled: true,
      },
      {
        id: "today-summary",
        icon: "ri:bar-chart-line",
        label: statsSummary,
        disabled: true,
      },
      { separator: true },
      {
        id: "engine-menu",
        icon: "ri:cpu-line",
        label: t("Engine", "语音引擎"),
        items: (["gemini", "doubao", "openai"] as const).map((eng) => ({
          id: `engine-${eng}`,
          icon: "ri:voiceprint-line",
          label: engineLabel(eng, state.zh),
          radio: true,
          checked: state.config.engine === eng,
          onClick: () => actions.selectEngine(eng),
        })),
      },
      {
        id: "mic-menu",
        icon: "ri:mic-line",
        label: t("Microphone", "麦克风"),
        items: micItems,
      },
      { separator: true },
      {
        id: "open-privacy",
        icon: "ri:shield-keyhole-line",
        label: t("Privacy Settings…", "隐私设置…"),
        onClick: () => actions.openSettings("privacy"),
      },
      {
        id: "open-settings",
        icon: "ri:settings-3-line",
        label: t("Settings…", "设置…"),
        onClick: () => actions.openSettings("inputs"),
      },
    ],
  };
}

export function recordingFooterStatus(state: ViewState) {
  if (state.phase === "idle") return null;
  return row(
    { minWidth: 0, gap: 8 },
    state.phase === "listening"
      ? levelMeter(state, 12)
      : h("Spinner", { width: 15, height: 15, textColor: "accent" }),
    text(phaseStatusLabel(state), { ...line, fontWeight: 600 }),
  );
}
