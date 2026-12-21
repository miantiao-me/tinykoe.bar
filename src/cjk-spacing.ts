// Matches TinyKoeKit's CJKSpacing rules: inserts one space only where a CJK
// character touches a Western letter/digit (or token suffix like C++ / 100%).

const GREEK_OR_CYRILLIC_ALPHA = /^\p{Alphabetic}$/u;

function isMark(cp: number): boolean {
  return (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  );
}

export function isWestern(cp: number): boolean {
  if ((cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a)) {
    return true;
  }
  if (cp === 0xd7 || cp === 0xf7) return false;
  if (cp >= 0xc0 && cp <= 0x24f) return true;
  if ((cp >= 0x370 && cp <= 0x3ff) || (cp >= 0x400 && cp <= 0x4ff)) {
    return GREEK_OR_CYRILLIC_ALPHA.test(String.fromCodePoint(cp));
  }
  return false;
}

export function isCJK(cp: number): boolean {
  return (
    (cp >= 0x2e80 && cp <= 0x2eff) ||
    (cp >= 0x2f00 && cp <= 0x2fdf) ||
    cp === 0x3005 ||
    cp === 0x3007 ||
    (cp >= 0x3041 && cp <= 0x3096) ||
    (cp >= 0x309d && cp <= 0x309f) ||
    (cp >= 0x30a1 && cp <= 0x30fa) ||
    (cp >= 0x30fc && cp <= 0x30ff) ||
    (cp >= 0x3105 && cp <= 0x312f) ||
    (cp >= 0x31a0 && cp <= 0x31bf) ||
    (cp >= 0x31f0 && cp <= 0x31ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x20000 && cp <= 0x323af)
  );
}

function isTokenSuffix(cp: number): boolean {
  return cp === 0x2b || cp === 0x23 || cp === 0x25; // + # %
}

function baseIndexBefore(i: number, codes: number[]): number {
  let j = i - 1;
  while (j >= 0 && isMark(codes[j] ?? 0)) j--;
  return j;
}

function endsWesternToken(j: number, codes: number[]): boolean {
  const code = codes[j] ?? 0;
  if (isWestern(code)) return true;
  if (!isTokenSuffix(code)) return false;
  let k = j;
  while (k >= 0) {
    const cur = codes[k] ?? 0;
    if (!isTokenSuffix(cur) && !isMark(cur)) break;
    k--;
  }
  return k >= 0 && isWestern(codes[k] ?? 0);
}

export function applyCJKSpacing(text: string): string {
  const chars = Array.from(text);
  if (chars.length <= 1) return text;
  const codes = chars.map((ch) => ch.codePointAt(0) ?? 0);
  if (!codes.some(isCJK)) return text;

  const out: string[] = [chars[0] ?? ""];
  for (let i = 1; i < chars.length; i++) {
    const code = codes[i] ?? 0;
    if (!isMark(code)) {
      const prev = baseIndexBefore(i, codes);
      if (prev >= 0) {
        if (isCJK(codes[prev] ?? 0) && isWestern(code)) {
          out.push(" ");
        } else if (isCJK(code) && endsWesternToken(prev, codes)) {
          out.push(" ");
        }
      }
    }
    out.push(chars[i] ?? "");
  }
  return out.join("");
}
