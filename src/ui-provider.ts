import {
  engineSupportsScreenshot,
  engineSupportsWindowContext,
  type EngineId,
  type GeminiModel,
  type OpenAIModel,
} from "./providers/index.ts";
import { HOTWORD_TOKEN_BUDGET } from "./token-estimate.ts";
import {
  body,
  button,
  engineLabel,
  h,
  icon,
  interactive,
  line,
  plural,
  row,
  segmentedControl,
  surfaceGroup,
  text,
  translate,
} from "./ui.ts";
import type { Actions, ViewState } from "./view-model.ts";

const ENGINES: readonly EngineId[] = ["gemini", "doubao", "openai"];

interface ModelOption<M extends string> {
  id: M;
  en: string;
  zh: string;
}

const GEMINI_MODELS: readonly ModelOption<GeminiModel>[] = [
  {
    id: "gemini-transcribe-live-1",
    en: "Live streaming · shows words as you speak",
    zh: "实时流式 · 边说边出字，松开快速收尾",
  },
  {
    id: "gemini-transcribe-1",
    en: "Upload on release · ~half cost, not stored by Google",
    zh: "松开后上传 · 单价约一半，Google 不留存记录",
  },
];

const OPENAI_MODELS: readonly ModelOption<OpenAIModel>[] = [
  {
    id: "gpt-live-transcribe",
    en: "Live streaming · real-time captions while speaking",
    zh: "实时流式 · 悬浮窗边说边显示字幕",
  },
  {
    id: "gpt-transcribe",
    en: "Upload on release · highest accuracy, lower cost",
    zh: "松开后上传 · 准确率更高、费用更低",
  },
];

function modelSection<M extends string>(
  title: string,
  options: readonly ModelOption<M>[],
  current: M,
  zh: boolean,
  onSelect: (model: M) => void,
) {
  return h(
    "Column",
    { fillWidth: true, gap: 5 },
    text(title, {
      fontSize: 11,
      fontWeight: 600,
      textColor: "textMuted",
      paddingLeft: 2,
    }),
    surfaceGroup(
      { padding: 3, gap: 2 },
      ...options.map((opt) => {
        const selected = opt.id === current;
        return h(
          "ButtonBase",
          {
            ...interactive,
            label: opt.id,
            fillWidth: true,
            padding: [8, 10],
            radius: 7,
            background: selected ? "accent/10" : "transparent",
            hover: { background: selected ? "accent/14" : "text/5" },
            pressed: { background: "text/9" },
            onClick: () => onSelect(opt.id),
          },
          row(
            { fillWidth: true, gap: 9 },
            icon(
              selected ? "radio-button-fill" : "checkbox-blank-circle-line",
              15,
              selected ? "accent" : "textMuted",
            ),
            h(
              "Column",
              { grow: 1, minWidth: 0, gap: 2 },
              text(opt.id, { fontSize: 12.5, fontWeight: selected ? 600 : 500, ...line }),
              text(zh ? opt.zh : opt.en, { fontSize: 11, textColor: "textMuted", wrap: true }),
            ),
          ),
        );
      }),
    ),
  );
}

function apiKeyStatusText(state: ViewState, engine: EngineId, hasKey: boolean): string {
  const t = translate(state.zh);
  if (!hasKey) return t("Missing", "未配置");
  if (engine === "doubao") {
    return state.doubaoPlan === "agent-plan"
      ? t("Saved · Agent Plan", "已存钥匙串 · Agent Plan")
      : t("Saved · Pay-as-you-go", "已存钥匙串 · 按量付费");
  }
  return t("Saved in Keychain", "已存于钥匙串");
}

export function providerView(state: ViewState, actions: Actions) {
  const t = translate(state.zh);
  const engine = state.config.engine;
  const hasKey = state.apiKeys[engine];
  const isTesting = state.test.kind === "testing" && state.test.engine === engine;
  const testResult = state.test.kind !== "idle" && state.test.engine === engine ? state.test : null;

  const { hotwordFit } = state.config;
  const overBudget = hotwordFit.dropped > 0;
  const supportsContext = engineSupportsWindowContext(engine);
  const supportsShot = engineSupportsScreenshot(engine);

  return h(
    "Scroll",
    { key: "provider-scroll", ...body, padding: [12, 16, 16, 16], gap: 10 },
    segmentedControl(
      ENGINES.map((id) => ({
        label: engineLabel(id, state.zh),
        selected: id === engine,
        dot: state.apiKeys[id],
        onClick: () => actions.selectEngine(id),
      })),
      true,
    ),
    surfaceGroup(
      { padding: [10, 12], gap: 8 },
      row(
        { fillWidth: true, gap: 6 },
        text(t("API Key", "API 密钥"), { fontSize: 12, fontWeight: 600 }),
        h("Box", {
          width: 6,
          height: 6,
          radius: 3,
          background: hasKey ? "success" : "warning",
        }),
        text(apiKeyStatusText(state, engine, hasKey), {
          fontSize: 11.5,
          textColor: hasKey ? "textMuted" : "warning",
          grow: 1,
          ...line,
        }),
      ),
      row(
        { fillWidth: true, gap: 8 },
        button(
          hasKey ? t("Edit Key", "修改密钥") : t("Configure Key", "填写密钥"),
          () => actions.openSettings("inputs"),
          { icon: "key-2-line", primary: !hasKey, subtle: hasKey, compact: true },
        ),
        button(
          isTesting ? t("Testing…", "测试中…") : t("Test", "连通测试"),
          () => actions.testProvider(),
          {
            icon: isTesting ? "loader-4-line" : "pulse-line",
            primary: hasKey,
            subtle: !hasKey,
            disabled: !hasKey || isTesting,
            compact: true,
          },
        ),
      ),
      testResult &&
        testResult.kind !== "testing" &&
        row(
          {
            fillWidth: true,
            padding: [6, 9],
            radius: 7,
            background: "surface",
            border: [1, testResult.kind === "ok" ? "success/40" : "danger/40"],
            gap: 6,
          },
          icon(
            testResult.kind === "ok" ? "checkbox-circle-line" : "error-warning-line",
            14,
            testResult.kind === "ok" ? "success" : "danger",
          ),
          text(testResult.kind === "ok" ? testResult.detail : testResult.message, {
            fontSize: 11.5,
            textColor: testResult.kind === "ok" ? "success" : "danger",
            grow: 1,
            wrap: true,
          }),
        ),
    ),
    engine === "gemini" &&
      modelSection(t("Model", "识别模型"), GEMINI_MODELS, state.config.geminiModel, state.zh, (m) =>
        actions.selectGeminiModel(m),
      ),
    engine === "openai" &&
      modelSection(t("Model", "识别模型"), OPENAI_MODELS, state.config.openaiModel, state.zh, (m) =>
        actions.selectOpenAIModel(m),
      ),
    surfaceGroup(
      { padding: [10, 12], gap: 6 },
      row(
        { fillWidth: true, gap: 8 },
        h(
          "Column",
          { grow: 1, minWidth: 0, gap: 2 },
          text(t("Hotwords & Context", "热词与上下文"), { fontSize: 12, fontWeight: 600 }),
          text(
            state.zh
              ? `热词 ${hotwordFit.totalTerms} 条 · 约 ${hotwordFit.totalTokens} / ${HOTWORD_TOKEN_BUDGET} tokens`
              : `${plural(hotwordFit.totalTerms, "hotword")} · ~${hotwordFit.totalTokens} / ${HOTWORD_TOKEN_BUDGET} tokens`,
            {
              fontSize: 11.5,
              textColor: overBudget ? "warning" : "textMuted",
              fontFeatures: "tnum",
            },
          ),
        ),
        button(t("Edit", "编辑"), () => actions.openSettings("inputs"), {
          compact: true,
          subtle: true,
        }),
      ),
      overBudget &&
        text(
          state.zh
            ? `超出 100 token 预算，末尾 ${hotwordFit.dropped} 条热词将不会随流式请求发送。`
            : `Over the 100-token budget; ${hotwordFit.dropped} trailing ${hotwordFit.dropped === 1 ? "term" : "terms"} will not be sent.`,
          { fontSize: 11, textColor: "warning", wrap: true },
        ),
      supportsContext
        ? row(
            { fillWidth: true, gap: 10, paddingTop: 2 },
            icon(
              "window-line",
              14,
              state.config.sendWindowContext && state.inputContext ? "accent" : "textMuted",
            ),
            text(
              !state.config.sendWindowContext
                ? t("Window context: Off", "窗口上下文：已关闭")
                : state.inputContext
                  ? t(
                      "Window context: Active (passwords never read)",
                      "窗口上下文：已启用（永不读取密码框）",
                    )
                  : t(
                      "Window context: Allow Input Context in Privacy",
                      "窗口上下文：需在隐私中开启「输入上下文」",
                    ),
              { fontSize: 11, textColor: "textMuted", grow: 1, wrap: true },
            ),
            state.config.sendWindowContext &&
              !state.inputContext &&
              button(t("Privacy", "去开启"), () => actions.openSettings("privacy"), {
                compact: true,
                subtle: true,
              }),
          )
        : text(
            t(
              "Gemini supports custom hotwords and does not read window context.",
              "Gemini 支持热词词表，不读取窗口上下文。",
            ),
            { fontSize: 11, textColor: "textMuted", wrap: true },
          ),
      supportsShot &&
        row(
          { fillWidth: true, gap: 10 },
          icon("screenshot-2-line", 14, state.config.includeScreenshot ? "accent" : "textMuted"),
          text(
            state.config.includeScreenshot
              ? t("Window screenshot: On (Doubao ASR)", "窗口截图：已开启（仅豆包 ASR）")
              : t("Window screenshot: Off (optional)", "窗口截图：关闭（可选）"),
            { fontSize: 11, textColor: "textMuted", grow: 1, wrap: true },
          ),
          state.config.includeScreenshot &&
            $metrix.platform === "darwin" &&
            button(t("Screen Access", "录屏权限"), () => actions.openScreenRecording(), {
              compact: true,
              subtle: true,
            }),
        ),
    ),
  );
}
