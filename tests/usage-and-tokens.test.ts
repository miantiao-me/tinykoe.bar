import { describe, expect, it, vi } from "vite-plus/test";
import { loadLocalOverrides, saveLocalOverrides } from "../src/settings.ts";
import { estimateTokens, fitHotwords, parseHotwords } from "../src/token-estimate.ts";
import { formatDayKey, formatSpeakingTime, UsageStore } from "../src/usage.ts";

describe("TokenEstimate", () => {
  it("counts wide CJK chars as 1 token and narrow ASCII as ~4 chars per token", () => {
    expect(estimateTokens("TinyKoe")).toBe(2);
    expect(estimateTokens("豆包")).toBe(2);
    expect(estimateTokens("豆包ASR")).toBe(3);
  });

  it("fits hotwords in order up to the 100-token budget", () => {
    const words = parseHotwords("TinyKoe\n\nMetrix.Bar\n  Volcengine  \n");
    expect(words).toEqual(["TinyKoe", "Metrix.Bar", "Volcengine"]);

    const many = Array.from({ length: 60 }, (_, i) => `术语${String(i).padStart(2, "0")}`);
    const fit = fitHotwords(many, 100);
    expect(fit.tokens).toBeLessThanOrEqual(100);
    expect(fit.dropped).toBeGreaterThan(0);
    expect(fit.kept.length + fit.dropped).toBe(60);
  });
});

describe("UsageStore", () => {
  it("aggregates daily metrics, streaks, and 53x7 heatmap quartiles without transcript text", () => {
    const store = new UsageStore();
    const today = new Date(2026, 11, 20, 12, 0, 0); // Dec 20, 2026
    const yesterday = new Date(2026, 11, 19, 12, 0, 0);
    const twoDaysAgo = new Date(2026, 11, 18, 12, 0, 0);
    const weekAgo = new Date(2026, 11, 10, 12, 0, 0);

    store.record(100, 15, yesterday);
    store.record(250, 40, twoDaysAgo);
    store.record(50, 8, weekAgo);

    // Yesterday keeps streak alive even before today's first dictation.
    let stats = store.stats(today);
    expect(stats.todayChars).toBe(0);
    expect(stats.streakDays).toBe(2);
    expect(stats.totalChars).toBe(400);
    expect(stats.totalSeconds).toBe(63);

    store.record(600, 90, today);
    stats = store.stats(today);
    expect(stats.todayChars).toBe(600);
    expect(stats.todaySessions).toBe(1);
    expect(stats.streakDays).toBe(3);

    const grid = store.heatmap(today);
    expect(grid.weeks).toHaveLength(53);
    expect(grid.weeks.every((w) => w.length === 7)).toBe(true);
    expect(grid.activeDays).toBe(4);

    const todayCell = grid.weeks.flat().find((c) => c.key === formatDayKey(today));
    expect(todayCell?.level).toBe(4);
    expect(todayCell?.chars).toBe(600);

    expect(formatSpeakingTime(45, false)).toBe("45s");
    expect(formatSpeakingTime(125, true)).toBe("2 分 5 秒");
    expect(formatSpeakingTime(3660, false)).toBe("1h 1m");

    store.clear();
    expect(store.stats(today).totalChars).toBe(0);
  });

  it("skips redundant storage writes when usage or local overrides did not change", () => {
    const map = new Map<string, string>();
    const setItem = vi.fn<(k: string, v: string) => void>((k, v) => {
      map.set(k, v);
    });
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => map.get(k) ?? null,
      setItem,
      removeItem: (k: string) => map.delete(k),
    });
    try {
      const store = new UsageStore();
      store.restore();
      store.clear(); // Already empty — must not write.
      expect(setItem).not.toHaveBeenCalled();

      store.record(120, 12, new Date(2026, 11, 20, 12, 0, 0));
      expect(setItem).toHaveBeenCalledTimes(1);
      store.clear();
      expect(setItem).toHaveBeenCalledTimes(2);
      store.clear(); // Second clear is a no-op.
      expect(setItem).toHaveBeenCalledTimes(2);

      loadLocalOverrides();
      saveLocalOverrides({ engine: "doubao" });
      saveLocalOverrides({ engine: "doubao" }); // Same content — must skip write.
      expect(setItem).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
