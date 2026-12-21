import { h, interactive, line, plural, row, surfaceGroup, text, tool, translate } from "./ui.ts";
import { formatSpeakingTime, type HeatmapCell } from "./usage.ts";
import type { Actions, ViewState } from "./view-model.ts";

const HEATMAP_LIGHT = ["#DCE4EC", "#A7E8DC", "#55CBB7", "#189E8B", "#0B665D"] as const;
const HEATMAP_DARK = ["#242B33", "#114440", "#166E66", "#20A698", "#3CE0CC"] as const;

const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function monthText(month: number, zh: boolean): string {
  return zh ? `${month + 1}月` : (MONTHS_EN[month] ?? "");
}

function formatDayDetail(cell: HeatmapCell, zh: boolean): string {
  return zh
    ? `${cell.key} · ${cell.chars.toLocaleString()} 字 · ${cell.sessions} 次 · ${formatSpeakingTime(cell.seconds, true)}`
    : `${cell.key} · ${plural(cell.chars, "char")} · ${plural(cell.sessions, "session")} · ${formatSpeakingTime(cell.seconds, false)}`;
}

function findSelectedCell(weeks: HeatmapCell[][], key: string): HeatmapCell | undefined {
  for (const week of weeks) {
    for (const cell of week) {
      if (!cell.future && cell.key === key) return cell;
    }
  }
  return undefined;
}

function metricColumn(label: string, value: string) {
  return h(
    "Column",
    { grow: 1, minWidth: 0, gap: 2 },
    text(label, { fontSize: 10.5, textColor: "textMuted", ...line }),
    text(value, { fontSize: 15, fontWeight: 700, fontFeatures: "tnum", ...line }),
  );
}

/** Compact 4-column single-row summary strip with aligned baselines. */
export function usageSummaryStrip(state: ViewState) {
  const t = translate(state.zh);
  const { usageStats } = state;
  return row(
    { fillWidth: true, alignItems: "start", gap: 10, padding: [2, 2] },
    metricColumn(
      t("Today", "今日"),
      state.zh
        ? `${usageStats.todayChars.toLocaleString()} 字`
        : usageStats.todayChars.toLocaleString(),
    ),
    metricColumn(
      t("Total", "累计"),
      state.zh
        ? `${usageStats.totalChars.toLocaleString()} 字`
        : usageStats.totalChars.toLocaleString(),
    ),
    metricColumn(t("Time", "时长"), formatSpeakingTime(usageStats.totalSeconds, state.zh)),
    metricColumn(
      t("Streak", "连续"),
      state.zh ? `${usageStats.streakDays} 天` : `${usageStats.streakDays}d`,
    ),
  );
}

/** Integrated usage section embedded directly on the Dictate home screen. */
export function usageSection(state: ViewState, actions: Actions, dark: boolean) {
  const t = translate(state.zh);
  const { usageStats, heatmap, selectedDayKey } = state;
  const palette = dark ? HEATMAP_DARK : HEATMAP_LIGHT;

  const selectedCell = findSelectedCell(heatmap.weeks, selectedDayKey);

  const CELL_SIZE = 6;
  const CELL_GAP = 1;
  const totalWeeks = heatmap.weeks.length;
  const gridWidth = totalWeeks * CELL_SIZE + Math.max(0, totalWeeks - 1) * CELL_GAP;

  const monthSpans: Array<{ label: string; weeks: number }> = [];
  if (heatmap.months.length > 0 && heatmap.months[0].weekIndex > 0) {
    monthSpans.push({ label: "", weeks: heatmap.months[0].weekIndex });
  }
  for (let i = 0; i < heatmap.months.length; i++) {
    const current = heatmap.months[i];
    const nextWeek = heatmap.months[i + 1]?.weekIndex ?? totalWeeks;
    const spanWeeks = Math.max(0, nextWeek - current.weekIndex);
    monthSpans.push({
      label: spanWeeks >= 3 ? monthText(current.month, state.zh) : "",
      weeks: spanWeeks,
    });
  }

  return h(
    "Column",
    { fillWidth: true, gap: 10 },
    usageSummaryStrip(state),
    surfaceGroup(
      { padding: [10, 12], gap: 7 },
      row(
        { fillWidth: true, gap: 6 },
        text(t("Activity", "听写活跃"), { fontSize: 12, fontWeight: 600 }),
        text(
          state.zh
            ? `· 活跃 ${heatmap.activeDays} 天`
            : `· ${plural(heatmap.activeDays, "active day")}`,
          { fontSize: 11, textColor: "textMuted", fontFeatures: "tnum", grow: 1, ...line },
        ),
        usageStats.totalChars > 0 &&
          tool(
            "delete-bin-line",
            t("Clear usage statistics", "清空用量统计"),
            () => actions.askClearUsage(true),
            t("Clear usage statistics", "清空用量统计"),
            24,
          ),
      ),
      // 53 columns × (6 DIP cell + 1 DIP gap) = 370 DIP, crisp integer pixels at 2x inside 440 DIP.
      h(
        "Column",
        { fillWidth: true, alignItems: "center", gap: 3 },
        h(
          "Row",
          { width: gridWidth, gap: 0, alignItems: "center" },
          ...monthSpans.map((span, idx) => {
            const isLast = idx === monthSpans.length - 1;
            const spanWidth = span.weeks * (CELL_SIZE + CELL_GAP) - (isLast ? CELL_GAP : 0);
            return h(
              "Box",
              { width: Math.max(0, spanWidth), height: 13, alignItems: "start" },
              span.label
                ? text(span.label, { fontSize: 9, textColor: "textMuted", singleLine: true })
                : null,
            );
          }),
        ),
        h(
          "Row",
          { width: gridWidth, gap: CELL_GAP, alignItems: "start" },
          ...heatmap.weeks.map((week) =>
            h(
              "Column",
              { gap: CELL_GAP, alignItems: "start" },
              ...week.map((cell) => {
                if (cell.future) {
                  return h("Box", {
                    width: CELL_SIZE,
                    height: CELL_SIZE,
                    radius: 1.5,
                    background: "transparent",
                  });
                }
                const detail = formatDayDetail(cell, state.zh);
                const isSelected = cell.key === selectedDayKey;
                return h("ButtonBase", {
                  ...interactive,
                  label: detail,
                  tooltip: detail,
                  width: CELL_SIZE,
                  height: CELL_SIZE,
                  radius: 1.5,
                  background: palette[cell.level],
                  ...(isSelected ? { border: [1, "text"] } : {}),
                  hover: { opacity: 0.78 },
                  pressed: { opacity: 0.65 },
                  onClick: () => actions.selectDay(cell.key),
                });
              }),
            ),
          ),
        ),
      ),
      row(
        { fillWidth: true, paddingTop: 1 },
        selectedCell
          ? text(formatDayDetail(selectedCell, state.zh), {
              fontSize: 10.5,
              textColor: "textMuted",
              fontFeatures: "tnum",
              grow: 1,
              ...line,
            })
          : text(t("Click any day for details.", "点击任意日期查看明细。"), {
              fontSize: 10.5,
              textColor: "textMuted",
              grow: 1,
              ...line,
            }),
        row(
          { gap: 3, shrink: 0 },
          text(t("Less", "少"), { fontSize: 9.5, textColor: "textMuted" }),
          ...palette.map((color) =>
            h("Box", { width: 6.5, height: 6.5, radius: 1.5, background: color }),
          ),
          text(t("More", "多"), { fontSize: 9.5, textColor: "textMuted" }),
        ),
      ),
    ),
  );
}
