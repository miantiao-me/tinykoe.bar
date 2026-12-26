import { usageSection, usageSummaryStrip } from "./ui-heatmap.ts";
import {
  activeModelLabel,
  badge,
  body,
  button,
  divider,
  engineLabel,
  formatShortcutLabel,
  h,
  icon,
  interactive,
  line,
  row,
  surfaceGroup,
  text,
  tool,
  translate,
  triggerModeLabel,
} from "./ui.ts";
import type { Actions, DeliveryStatus, ViewState } from "./view-model.ts";

function deliveryBadgeLabel(status: DeliveryStatus, zh: boolean): string {
  const t = translate(zh);
  if (status === "pasted") return t("Pasted", "已写入");
  if (status === "copied") return t("Copied", "已复制");
  return t("Partial", "部分结果");
}

function shortcutSubtitle(state: ViewState): string {
  const t = translate(state.zh);
  if (state.shortcutError) {
    return t("Registration failed — pick another key", "注册失败，请换一个按键");
  }
  if (!state.config.shortcut) {
    return t("Set a global shortcut to dictate anywhere", "设置全局快捷键，即可跨应用听写");
  }
  return t(
    `${triggerModeLabel(state.config.triggerMode, false)} · Esc to cancel`,
    `${triggerModeLabel(state.config.triggerMode, true)} · 按 Esc 取消`,
  );
}

/** Compact two-row command strip combining Shortcut + Active Engine without bulky double cards. */
function quickControlStrip(state: ViewState, actions: Actions) {
  const t = translate(state.zh);
  const activeEngine = state.config.engine;
  const hasKey = state.apiKeys[activeEngine];
  const modelText = activeModelLabel(
    activeEngine,
    state.config.geminiModel,
    state.config.openaiModel,
    state.doubaoPlan,
    state.zh,
  );
  const keyText = state.config.shortcut
    ? formatShortcutLabel(state.config.shortcut, state.zh)
    : t("Set Key", "设置快捷键");

  return surfaceGroup(
    { gap: 0 },
    h(
      "ButtonBase",
      {
        ...interactive,
        label: t("Configure shortcut", "配置快捷键"),
        fillWidth: true,
        padding: [9, 12],
        radius: 9,
        background: "transparent",
        hover: { background: "text/5" },
        pressed: { background: "text/9" },
        onClick: () => actions.openSettings("inputs"),
      },
      row(
        { fillWidth: true, gap: 9 },
        icon("keyboard-line", 15, state.shortcutError ? "danger" : "textMuted"),
        text(shortcutSubtitle(state), {
          fontSize: 12,
          textColor: state.shortcutError ? "danger" : "text",
          grow: 1,
          minWidth: 0,
          wrap: true,
        }),
        h(
          "Box",
          {
            padding: [3, 8],
            minHeight: 24,
            radius: 6,
            background: "surface",
            border: [1, state.shortcutError ? "danger" : "border"],
            center: true,
            shrink: 0,
          },
          text(keyText, { fontSize: 11.5, fontWeight: 600, singleLine: true }),
        ),
      ),
    ),
    divider(12),
    row(
      { fillWidth: true, padding: [6, 10, 6, 12], gap: 8 },
      h(
        "ButtonBase",
        {
          ...interactive,
          label: t("Switch speech engine", "切换语音引擎"),
          grow: 1,
          minWidth: 0,
          padding: [4, 2],
          radius: 7,
          background: "transparent",
          hover: { background: "text/5" },
          pressed: { background: "text/9" },
          onClick: () => actions.setTab("provider"),
        },
        row(
          { fillWidth: true, gap: 8 },
          icon(hasKey ? "cpu-line" : "key-2-line", 15, hasKey ? "accent" : "warning"),
          text(engineLabel(activeEngine, state.zh), { fontSize: 12.5, fontWeight: 600, shrink: 0 }),
          text(hasKey ? modelText : t("API key required", "未配置 API Key"), {
            fontSize: 11.5,
            textColor: hasKey ? "textMuted" : "warning",
            grow: 1,
            ...line,
          }),
          hasKey && icon("arrow-right-s-line", 15, "textMuted"),
        ),
      ),
      !hasKey &&
        button(t("Add Key", "去配置"), () => actions.openSettings("inputs"), {
          compact: true,
          primary: true,
        }),
    ),
  );
}

/** Single-line inline permission notice; disappears completely once granted. */
function permissionRow(state: ViewState, actions: Actions) {
  const t = translate(state.zh);
  const missingKey = !state.apiKeys[state.config.engine];

  if (!state.microphone) {
    return row(
      {
        fillWidth: true,
        padding: [8, 10, 8, 12],
        radius: 9,
        background: "warning/10",
        border: [1, "warning/35"],
        gap: 9,
      },
      icon("mic-off-line", 15, "warning"),
      text(
        t("Allow Microphone access in Privacy to dictate.", "在隐私中开启麦克风权限后即可听写。"),
        {
          fontSize: 12,
          textColor: "text",
          grow: 1,
          wrap: true,
        },
      ),
      button(t("Privacy", "隐私设置"), () => actions.openSettings("privacy"), {
        compact: true,
        primary: !missingKey,
        subtle: missingKey,
      }),
    );
  }

  if (state.insertion === "disabled" || state.insertion === "needsAccess") {
    const needsSystem = state.insertion === "needsAccess";
    return row(
      {
        fillWidth: true,
        padding: [7, 10, 7, 12],
        radius: 9,
        background: "surfaceHover",
        border: [1, "border"],
        gap: 9,
      },
      icon(needsSystem ? "shield-keyhole-line" : "edit-line", 14, "textMuted"),
      text(
        needsSystem
          ? t("Grant macOS Accessibility to paste automatically.", "授予辅助功能权限即可自动写入。")
          : t(
              "Allow Text Insertion in Privacy to paste in other apps.",
              "开启「写入文字」即可跨应用输入。",
            ),
        { fontSize: 11.5, textColor: "textMuted", grow: 1, wrap: true },
      ),
      button(
        needsSystem ? t("System", "系统设置") : t("Allow", "去开启"),
        () => (needsSystem ? actions.openAccessibility() : actions.openSettings("privacy")),
        { compact: true, subtle: true },
      ),
    );
  }

  return null;
}

export function dictateView(state: ViewState, actions: Actions, dark: boolean, width: number) {
  const t = translate(state.zh);
  const activeEngine = state.config.engine;
  const modelText = activeModelLabel(
    activeEngine,
    state.config.geminiModel,
    state.config.openaiModel,
    state.doubaoPlan,
    state.zh,
  );

  if (state.phase !== "idle") {
    return h(
      "Column",
      { ...body, padding: [12, 16], gap: 10 },
      row(
        { fillWidth: true },
        icon("voiceprint-line", 14, "accent"),
        text(`${engineLabel(activeEngine, state.zh)} · ${modelText}`, {
          fontSize: 12,
          fontWeight: 600,
          textColor: "accent",
          grow: 1,
          ...line,
        }),
        text(t("Esc to cancel", "按 Esc 取消"), { fontSize: 11, textColor: "textMuted" }),
      ),
      state.liveText
        ? h(
            "Scroll",
            { key: "panel-live-transcript", ...body, followEnd: true, padding: [4, 2] },
            text(state.liveText, {
              fillWidth: true,
              fontSize: 18,
              lineHeight: 1.55,
              wrap: true,
              selectable: true,
              selectionColor: "selection",
            }),
          )
        : h(
            "Column",
            { ...body, justify: "center", alignItems: "center", gap: 6 },
            text(
              state.phase === "finishing"
                ? t("Transcribing audio…", "正在识别语音…")
                : state.streamsLive
                  ? t("Start speaking…", "请开始说话…")
                  : t("Listening… transcript appears on release", "正在录音… 松开后显示结果"),
              { fontSize: 15, textColor: "textMuted", textAlign: "center", wrap: true },
            ),
          ),
    );
  }

  return h(
    "Scroll",
    { key: "dictate-scroll", ...body, padding: [8, 16], gap: 8 },
    quickControlStrip(state, actions),
    permissionRow(state, actions),
    state.lastResult
      ? h(
          "Column",
          { fillWidth: true, gap: 12 },
          surfaceGroup(
            { padding: [10, 12], gap: 8, background: "surface" },
            row(
              { fillWidth: true, gap: 6 },
              text(t("Last Result", "本次结果"), { fontSize: 12, fontWeight: 600, grow: 1 }),
              badge(
                deliveryBadgeLabel(state.lastResult.status, state.zh),
                state.lastResult.status.startsWith("partial") ? "warning" : "success",
                "surfaceHover",
              ),
              tool(
                "file-copy-line",
                t("Copy", "复制"),
                () => actions.copyLastResult(),
                undefined,
                24,
              ),
              tool(
                "close-line",
                t("Dismiss", "清除"),
                () => actions.clearLastResult(),
                undefined,
                24,
              ),
            ),
            text(state.lastResult.text, {
              fillWidth: true,
              fontSize: 14,
              lineHeight: 1.5,
              wrap: true,
              selectable: true,
              selectionColor: "selection",
            }),
          ),
          usageSummaryStrip(state),
        )
      : usageSection(state, actions, dark, width),
  );
}
