// Daily aggregated dictation metrics only — no transcript text is ever stored.

export interface DayUsage {
  sessions: number;
  chars: number;
  seconds: number;
}

export interface UsageStats {
  todayChars: number;
  todaySessions: number;
  totalChars: number;
  totalSeconds: number;
  streakDays: number;
}

export interface HeatmapCell {
  key: string;
  chars: number;
  sessions: number;
  seconds: number;
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
}

export interface HeatmapMonthLabel {
  weekIndex: number;
  month: number; // 0..11
}

export interface HeatmapGrid {
  weeks: HeatmapCell[][]; // 53 columns × 7 rows (Sun..Sat)
  months: HeatmapMonthLabel[];
  activeDays: number;
}

const STORAGE_KEY = "tinykoe.usage.v1";
const WEEKS_COUNT = 53;

export function formatDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, delta: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta);
}

export class UsageStore {
  private days: Record<string, DayUsage> = {};
  private lastPersisted: string | null = null;

  restore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        this.days = {};
        this.lastPersisted = null;
        return;
      }
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const clean: Record<string, DayUsage> = {};
      for (const [key, value] of Object.entries(parsed)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !value || typeof value !== "object") continue;
        const item = value as Record<string, unknown>;
        const sessions =
          typeof item.sessions === "number" && item.sessions > 0 ? Math.floor(item.sessions) : 0;
        const chars = typeof item.chars === "number" && item.chars > 0 ? Math.floor(item.chars) : 0;
        const seconds =
          typeof item.seconds === "number" && item.seconds > 0 ? Math.floor(item.seconds) : 0;
        if (sessions > 0 || chars > 0 || seconds > 0) {
          clean[key] = { sessions, chars, seconds };
        }
      }
      this.days = clean;
      this.lastPersisted = JSON.stringify(clean);
    } catch {
      this.days = {};
      this.lastPersisted = null;
    }
  }

  private persist() {
    const serialized = JSON.stringify(this.days);
    if (serialized === this.lastPersisted) return;
    try {
      localStorage.setItem(STORAGE_KEY, serialized);
      this.lastPersisted = serialized;
    } catch {
      /* Storage may be unavailable or full. */
    }
  }

  record(chars: number, seconds: number, now = new Date()) {
    const key = formatDayKey(now);
    const current = this.days[key] ?? { sessions: 0, chars: 0, seconds: 0 };
    this.days[key] = {
      sessions: current.sessions + 1,
      chars: current.chars + Math.max(0, Math.round(chars)),
      seconds: current.seconds + Math.max(0, Math.round(seconds)),
    };
    this.persist();
  }

  clear() {
    if (Object.keys(this.days).length === 0) return;
    this.days = {};
    this.persist();
  }

  entry(key: string): DayUsage {
    return this.days[key] ?? { sessions: 0, chars: 0, seconds: 0 };
  }

  stats(now = new Date()): UsageStats {
    const today = startOfLocalDay(now);
    const todayEntry = this.entry(formatDayKey(today));
    let totalChars = 0;
    let totalSeconds = 0;
    for (const entry of Object.values(this.days)) {
      totalChars += entry.chars;
      totalSeconds += entry.seconds;
    }

    // Streak: consecutive days ending today, or yesterday if today has no usage yet.
    let cursor = today;
    if (this.entry(formatDayKey(cursor)).sessions === 0) {
      cursor = addDays(cursor, -1);
    }
    let streakDays = 0;
    while (this.entry(formatDayKey(cursor)).sessions > 0) {
      streakDays++;
      cursor = addDays(cursor, -1);
    }

    return {
      todayChars: todayEntry.chars,
      todaySessions: todayEntry.sessions,
      totalChars,
      totalSeconds,
      streakDays,
    };
  }

  heatmap(now = new Date()): HeatmapGrid {
    const today = startOfLocalDay(now);
    const todayTime = today.getTime();
    // End of the last column is the Saturday of the current week.
    const endOfWeek = addDays(today, 6 - today.getDay());
    const start = addDays(endOfWeek, -(WEEKS_COUNT * 7 - 1));

    const nonZeroChars: number[] = [];
    for (let i = 0; i < WEEKS_COUNT * 7; i++) {
      const date = addDays(start, i);
      if (date.getTime() > todayTime) continue;
      const chars = this.entry(formatDayKey(date)).chars;
      if (chars > 0) nonZeroChars.push(chars);
    }
    nonZeroChars.sort((a, b) => a - b);

    const quantile = (p: number) => {
      if (nonZeroChars.length === 0) return 0;
      const idx = Math.min(nonZeroChars.length - 1, Math.floor(p * (nonZeroChars.length - 1)));
      return nonZeroChars[idx] ?? 0;
    };
    const q1 = quantile(0.25);
    const q2 = quantile(0.5);
    const q3 = quantile(0.75);

    const levelFor = (chars: number): 0 | 1 | 2 | 3 | 4 => {
      if (chars <= 0) return 0;
      if (chars <= q1) return 1;
      if (chars <= q2) return 2;
      if (chars <= q3) return 3;
      return 4;
    };

    const weeks: HeatmapCell[][] = [];
    const months: HeatmapMonthLabel[] = [];
    let lastMonth = -1;

    for (let w = 0; w < WEEKS_COUNT; w++) {
      const col: HeatmapCell[] = [];
      for (let d = 0; d < 7; d++) {
        const date = addDays(start, w * 7 + d);
        const future = date.getTime() > todayTime;
        const key = formatDayKey(date);
        const entry = future ? { sessions: 0, chars: 0, seconds: 0 } : this.entry(key);
        col.push({
          key,
          chars: entry.chars,
          sessions: entry.sessions,
          seconds: entry.seconds,
          level: future ? 0 : levelFor(entry.chars),
          future,
        });
        if (d === 0 && !future) {
          const month = date.getMonth();
          if (month !== lastMonth) {
            months.push({ weekIndex: w, month });
            lastMonth = month;
          }
        }
      }
      weeks.push(col);
    }

    return { weeks, months, activeDays: nonZeroChars.length };
  }
}

export function formatSpeakingTime(seconds: number, zh: boolean): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return zh ? `${s} 秒` : `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return zh ? (rem ? `${m} 分 ${rem} 秒` : `${m} 分`) : rem ? `${m}m ${rem}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return zh ? (remM ? `${h} 时 ${remM} 分` : `${h} 小时`) : remM ? `${h}h ${remM}m` : `${h}h`;
}
