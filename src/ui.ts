import type { EngineId, GeminiModel, OpenAIModel } from "./providers/index.ts";
import type { TriggerMode } from "./settings.ts";

type Props = Record<string, unknown>;
export type Node = { type: string; props: Props; children: Node[] };
export type Child = Node | false | null | undefined;

export function h(type: string, props: Props = {}, ...children: Child[]): Node {
  return { type, props, children: children.filter((child): child is Node => Boolean(child)) };
}

export function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

export function translate(zh: boolean) {
  return (en: string, cn: string) => (zh ? cn : en);
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : pluralForm}`;
}

export function detectZh(locale?: string | null): boolean {
  if (!locale) return false;
  const cleaned = locale.split(".")[0]?.trim() ?? "";
  return /^zh(?:$|[-_](?:hans|cn|sg)(?:[-_]|$))/i.test(cleaned);
}

export function formatError(raw: string, zh: boolean, secret = ""): string {
  let msg = raw.trim();
  if (secret && secret.length >= 4) {
    msg = msg.split(secret).join("[redacted]");
  }
  msg = msg
    .replace(/([?&]key=)[^&\s]+/gi, "$1[redacted]")
    .replace(/(Bearer\s+)\S+/gi, "$1[redacted]");
  if (!zh) return msg;
  const map: Record<string, string> = {
    "Missing API key": "未配置 API Key",
    "Invalid API key": "API Key 无效",
    "Connection timed out": "连接超时，请检查网络或代理设置",
    "Timed out waiting for server response": "等待服务端响应超时",
    "No response from server": "服务端未响应",
    "Gemini did not answer in time": "Gemini 响应超时",
    "Connection closed before setup completed": "初始化完成前连接已断开",
    "Connection closed": "连接已关闭",
    "Connection failed": "连接失败",
    "Failed to connect to speech engine": "连接语音引擎失败",
    "Transcription failed": "语音识别失败",
    "Recording is too long to transcribe (25 MB limit)": "录音超出单次上传上限（25 MB）",
    "Unexpected response from Gemini": "Gemini 返回了非预期响应",
    "Unexpected response from OpenAI": "OpenAI 返回了非预期响应",
  };
  return map[msg] ?? msg;
}

export function divider(inset = 0) {
  if (inset > 0) {
    return h(
      "Box",
      { fillWidth: true, padding: [0, inset], shrink: 0 },
      h("Box", { fillWidth: true, height: 1, background: "border" }),
    );
  }
  return h("Box", { fillWidth: true, height: 1, background: "border", shrink: 0 });
}

// Restrained teal-emerald palette: neutral chrome, accent reserved for voice vitality,
// primary action, and heatmap intensity.
export function theme(dark: boolean) {
  return {
    theme: dark ? "dark" : "light",
    themeColors: dark
      ? {
          textMuted: "#9AA4B2",
          danger: "#F87171",
          warning: "#FBBF24",
          success: "#2DD4BF",
          accent: "#2DD4BF",
          accentHover: "#5EEAD4",
          accentPressed: "#14B8A6",
          accentText: "#042F2E",
          selection: "#134E4A",
          focus: "#2DD4BF",
        }
      : {
          textMuted: "#57606A",
          danger: "#C62828",
          warning: "#B45309",
          success: "#0F766E",
          accent: "#0F766E",
          accentHover: "#0D645D",
          accentPressed: "#0A524C",
          accentText: "#FFFFFF",
          selection: "#CCFBF1",
          focus: "#0F766E",
        },
    textColor: "text",
    background: "transparent",
    fontSize: 13,
  };
}

export const line = { singleLine: true, ellipsis: "…", minWidth: 0 };
export const caption = { fontSize: 12, textColor: "textMuted", lineHeight: 1.45, wrap: true };
export const body = { fillWidth: true, grow: 1, minHeight: 0 };

export function text(content: string, props: Props = {}) {
  return h("Text", { text: content, ...props });
}

export function icon(name: string, size = 15, color?: string) {
  return h("Icon", {
    name: `ri:${name}`,
    width: size,
    height: size,
    shrink: 0,
    ...(color && { textColor: color }),
  });
}

export function row(props: Props, ...children: Child[]) {
  return h("Row", { alignItems: "center", gap: 8, ...props }, ...children);
}

export const interactive = {
  cursor: "pointer",
  radius: 8,
  background: "transparent",
  focusRingColor: "focus",
  hover: { background: "surfaceHover", textColor: "text" },
  pressed: { background: "surfacePressed" },
};

export function tool(name: string, label: string, onClick: () => void, tooltip = label, size = 28) {
  return h(
    "ButtonBase",
    {
      ...interactive,
      label,
      tooltip,
      hover: { background: "text/8", textColor: "text" },
      pressed: { background: "text/14", textColor: "text" },
      width: size,
      height: size,
      textColor: "textMuted",
      onClick,
    },
    icon(name, size <= 24 ? 14 : 15),
  );
}

export interface ButtonOptions {
  icon?: string;
  primary?: boolean;
  subtle?: boolean;
  danger?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  label?: string;
  compact?: boolean;
}

export function button(captionText: string, onClick: () => void, options: ButtonOptions = {}) {
  const disabled = options.disabled === true;
  const tone =
    disabled && options.primary
      ? {
          background: "surfacePressed",
          border: [1, "border"],
          textColor: "textMuted",
        }
      : options.primary
        ? {
            background: "accent",
            textColor: "accentText",
            ...(!disabled && {
              hover: { background: "accentHover" },
              pressed: { background: "accentPressed" },
            }),
          }
        : options.danger
          ? {
              background: "danger",
              textColor: "accentText",
              ...(!disabled && {
                hover: { opacity: 0.88 },
                pressed: { opacity: 0.76 },
              }),
            }
          : options.subtle
            ? {
                background: "surfaceHover",
                border: [1, "border"],
                ...(disabled
                  ? { textColor: "textMuted" }
                  : {
                      hover: { background: "surfacePressed", textColor: "text" },
                      pressed: { opacity: 0.82 },
                    }),
              }
            : {};

  return h(
    "ButtonBase",
    {
      radius: 8,
      background: "transparent",
      focusRingColor: "focus",
      ...(!disabled && interactive),
      label: options.label ?? captionText,
      padding: options.compact ? [4, 10] : [6, 13],
      minHeight: options.compact ? 26 : 31,
      gap: 6,
      fontWeight: 600,
      ...(options.autoFocus && { autoFocus: true }),
      ...(disabled ? { disabled: true, dimDisabled: false, opacity: 0.68 } : {}),
      ...tone,
      onClick,
    },
    options.icon ? icon(options.icon, options.compact ? 14 : 15) : null,
    text(captionText, { ...line, fontSize: options.compact ? 12 : 13 }),
  );
}

export function badge(label: string, color = "textMuted", bg = "surfaceHover") {
  return h(
    "Box",
    { padding: [2, 7], radius: 6, background: bg, shrink: 0 },
    text(label, { fontSize: 11, fontWeight: 600, textColor: color, singleLine: true }),
  );
}

export function surfaceGroup(props: Props, ...children: Child[]) {
  return h(
    "Column",
    {
      fillWidth: true,
      radius: 10,
      background: "surfaceHover",
      border: [1, "border"],
      ...props,
    },
    ...children,
  );
}

export interface SegmentItem {
  label: string;
  selected: boolean;
  dot?: boolean;
  onClick: () => void;
}

export function segmentedControl(items: SegmentItem[], fillWidth = false) {
  return h(
    "Row",
    {
      padding: fillWidth ? 3 : 2,
      gap: fillWidth ? 3 : 2,
      radius: fillWidth ? 9 : 8,
      background: "surfaceHover",
      border: [1, "border"],
      ...(fillWidth ? { fillWidth: true } : { shrink: 0 }),
    },
    ...items.map((item) =>
      h(
        "ButtonBase",
        {
          ...interactive,
          label: item.label,
          ...(fillWidth ? { grow: 1, minHeight: 28 } : { minHeight: 24, padding: [3, 11] }),
          radius: 6,
          background: item.selected ? "surface" : "transparent",
          ...(item.selected && { border: [1, "border"] }),
          textColor: item.selected ? "text" : "textMuted",
          hover: { background: item.selected ? "surface" : "text/5", textColor: "text" },
          pressed: { opacity: 0.85 },
          onClick: item.onClick,
        },
        item.dot
          ? row(
              { gap: 5 },
              text(item.label, {
                fontSize: fillWidth ? 12 : 11.5,
                fontWeight: item.selected ? 600 : 500,
                singleLine: true,
              }),
              h("Box", { width: 5, height: 5, radius: 2.5, background: "accent" }),
            )
          : text(item.label, {
              fontSize: fillWidth ? 12 : 11.5,
              fontWeight: item.selected ? 600 : 500,
              singleLine: true,
            }),
      ),
    ),
  );
}

export function confirmDialog(
  zh: boolean,
  title: string,
  message: string,
  verb: string,
  resolve: (ok: boolean) => void,
  danger = false,
) {
  const cancel = zh ? "取消" : "Cancel";
  return h(
    "DialogBase",
    {
      key: `confirm-${title}`,
      open: true,
      onOpenChange: (open: boolean) => {
        if (!open) resolve(false);
      },
    },
    h("Part", { name: "backdrop", background: "#00000080" }),
    h(
      "Part",
      {
        name: "panel",
        role: "alertDialog",
        label: title,
        width: 328,
        padding: 18,
        gap: 10,
        radius: 12,
        background: "surface",
        border: [1, "border"],
        shortcuts: { Escape: () => resolve(false) },
      },
      text(title, { fontSize: 15, fontWeight: 600, wrap: true }),
      text(message, { ...caption, fontSize: 13 }),
      row(
        { fillWidth: true, paddingTop: 6, gap: 8 },
        h("Spacer"),
        button(cancel, () => resolve(false), { subtle: true, autoFocus: true }),
        button(verb, () => resolve(true), danger ? { danger: true } : { primary: true }),
      ),
    ),
  );
}

export function engineLabel(engine: EngineId, zh: boolean): string {
  switch (engine) {
    case "gemini":
      return "Gemini";
    case "doubao":
      return zh ? "豆包 ASR" : "Doubao ASR";
    case "openai":
      return "OpenAI";
  }
}

export function triggerModeLabel(mode: TriggerMode, zh: boolean): string {
  switch (mode) {
    case "hold":
      return zh ? "按住说话" : "Hold";
    case "tap":
      return zh ? "单击开关" : "Tap";
    case "double-tap":
      return zh ? "双击开始" : "Double-tap";
  }
}

export function activeModelLabel(
  engine: EngineId,
  geminiModel: GeminiModel,
  openaiModel: OpenAIModel,
  doubaoPlan: "agent-plan" | "pay-as-you-go" | null,
  zh: boolean,
): string {
  if (engine === "gemini") return geminiModel;
  if (engine === "openai") return openaiModel;
  if (doubaoPlan === "agent-plan") return "Agent Plan";
  if (doubaoPlan === "pay-as-you-go") return zh ? "按量付费" : "Pay-as-you-go";
  return "ASR 2.0";
}

const SHORTCUT_MODIFIERS: Record<string, { side: "Left" | "Right"; mac: string; pc: string }> = {
  RightAlt: { side: "Right", mac: "⌥", pc: "Alt" },
  LeftAlt: { side: "Left", mac: "⌥", pc: "Alt" },
  RightCtrl: { side: "Right", mac: "⌃", pc: "Ctrl" },
  LeftCtrl: { side: "Left", mac: "⌃", pc: "Ctrl" },
  RightCmd: { side: "Right", mac: "⌘", pc: "⌘" },
  LeftCmd: { side: "Left", mac: "⌘", pc: "⌘" },
  RightShift: { side: "Right", mac: "⇧", pc: "Shift" },
  LeftShift: { side: "Left", mac: "⇧", pc: "Shift" },
};

export function formatShortcutLabel(shortcut: string, zh: boolean): string {
  if (shortcut === "Fn") return zh ? "Fn / 地球键" : "Fn";
  const spec = SHORTCUT_MODIFIERS[shortcut];
  if (!spec) return shortcut;
  const key = $metrix.platform === "darwin" ? spec.mac : spec.pc;
  const side = zh ? (spec.side === "Right" ? "右" : "左") : spec.side;
  return `${side} ${key}`;
}
