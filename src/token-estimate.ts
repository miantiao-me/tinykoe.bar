export const HOTWORD_TOKEN_BUDGET = 100;

export function estimateTokens(text: string): number {
  let wide = 0;
  let narrow = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp >= 0x2e80) wide++;
    else narrow++;
  }
  return wide + Math.floor((narrow + 3) / 4);
}

export function parseHotwords(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export interface HotwordBudgetFit {
  kept: string[];
  tokens: number;
  dropped: number;
  totalTerms: number;
  totalTokens: number;
}

export function fitHotwords(words: string[], budget = HOTWORD_TOKEN_BUDGET): HotwordBudgetFit {
  const kept: string[] = [];
  let used = 0;
  let totalTokens = 0;
  let fitting = true;
  for (const word of words) {
    const cost = Math.max(1, estimateTokens(word));
    totalTokens += cost;
    if (fitting && used + cost <= budget) {
      kept.push(word);
      used += cost;
    } else {
      fitting = false;
    }
  }
  return {
    kept,
    tokens: used,
    dropped: words.length - kept.length,
    totalTerms: words.length,
    totalTokens,
  };
}
