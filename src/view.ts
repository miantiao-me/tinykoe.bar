import { dictateView } from "./ui-dictate.ts";
import { overlayView, recordingFooterStatus, trayView } from "./ui-hud.ts";
import { providerView } from "./ui-provider.ts";
import {
  body,
  button,
  confirmDialog,
  divider,
  h,
  icon,
  line,
  row,
  segmentedControl,
  text,
  theme,
  tool,
  translate,
} from "./ui.ts";
import type { Actions, ViewState } from "./view-model.ts";

/** Compact two-tab switcher integrated into the single header row (eliminates separate tab bar). */
function headerSegment(state: ViewState, actions: Actions) {
  const t = translate(state.zh);
  return segmentedControl([
    {
      label: t("Dictate", "听写"),
      selected: state.tab === "dictate",
      onClick: () => actions.setTab("dictate"),
    },
    {
      label: t("Provider", "引擎"),
      selected: state.tab === "provider",
      onClick: () => actions.setTab("provider"),
    },
  ]);
}

function idleFooterNote(state: ViewState): string {
  const t = translate(state.zh);
  const base = t("Zero transcript storage", "不保存转写原文");
  if (state.config.pressReturnAfterPaste) {
    return `${base} · ${t("Return after paste", "写后回车")}`;
  }
  return base;
}

function footerBar(state: ViewState, actions: Actions) {
  const t = translate(state.zh);
  const idle = state.phase === "idle";
  const listening = state.phase === "listening";
  const canStart = state.microphone && state.apiKeys[state.config.engine];

  return h(
    "Column",
    { fillWidth: true, shrink: 0 },
    divider(),
    row(
      { fillWidth: true, padding: [9, 16], gap: 8 },
      idle
        ? row(
            { grow: 1, minWidth: 0, gap: 6 },
            icon("shield-check-line", 13.5, "textMuted"),
            text(idleFooterNote(state), { fontSize: 11.5, textColor: "textMuted", ...line }),
          )
        : recordingFooterStatus(state),
      !idle && h("Spacer"),
      !idle && button(t("Cancel", "取消"), () => actions.cancelRecord(), { subtle: true }),
      idle
        ? button(t("Record", "录音"), () => actions.toggleRecord(), {
            icon: "mic-fill",
            primary: true,
            disabled: !canStart,
          })
        : listening &&
            button(t("Finish", "完成"), () => actions.finishRecord(), {
              icon: "stop-fill",
              primary: true,
            }),
    ),
  );
}

export function view(state: ViewState, actions: Actions, dark: boolean, width = 440) {
  const t = translate(state.zh);
  const idle = state.phase === "idle";
  const showProvider = state.tab === "provider" && idle;
  const hud = overlayView(state, actions);

  return {
    tray: trayView(state, actions),
    panel: h(
      "Themed",
      {
        ...theme(dark),
        preferredWidth: 440,
        preferredHeight: 436,
        fill: true,
        minHeight: 0,
        alignItems: "center",
      },
      h(
        "Column",
        {
          ...body,
          safeArea: true,
          maxWidth: 560,
          ...(!showProvider && idle && !state.lastResult ? { maxHeight: 500 } : {}),
        },
        row(
          { fillWidth: true, shrink: 0, padding: [10, 14, 10, 16], gap: 8, minHeight: 48 },
          icon("voiceprint-line", 18, "accent"),
          (!idle || width >= 380) &&
            text("TinyKoe", { fontSize: 14.5, fontWeight: 700, shrink: 0 }),
          h("Spacer"),
          idle && headerSegment(state, actions),
          h("Spacer"),
          idle &&
            tool(
              "shield-keyhole-line",
              t("Privacy Settings", "隐私设置"),
              () => actions.openSettings("privacy"),
              t(
                "Microphone, text insertion, and input context permissions",
                "麦克风、文字写入与输入上下文权限",
              ),
            ),
          idle &&
            tool("settings-3-line", t("Settings", "设置"), () => actions.openSettings("inputs")),
        ),
        divider(),
        !!state.notice &&
          h(
            "Column",
            { fillWidth: true, shrink: 0 },
            row(
              { fillWidth: true, padding: [5, 10, 5, 16], background: "surfaceHover", gap: 8 },
              icon("information-line", 14, "textMuted"),
              text(state.notice, { fontSize: 12, wrap: true, minWidth: 0, grow: 1 }),
              tool("close-line", t("Dismiss", "关闭"), () => actions.clearNotice(), undefined, 24),
            ),
            divider(),
          ),
        showProvider ? providerView(state, actions) : dictateView(state, actions, dark, width),
        // Only show the dictation footer on the Dictate screen or while actively recording.
        (!showProvider || !idle) && footerBar(state, actions),
        state.confirmClearUsage &&
          confirmDialog(
            state.zh,
            t("Clear usage statistics?", "清空用量统计？"),
            t(
              "All daily counts, speaking time, and streak history will be removed from this device.",
              "将清除本机保存的所有每日字数、说话时长和连续天数记录。",
            ),
            t("Clear", "清空"),
            (ok) => (ok ? actions.confirmClearUsage() : actions.askClearUsage(false)),
            true,
          ),
      ),
    ),
    ...(hud && { overlay: hud }),
  };
}
