/**
 * Two Hangul keyboard states and no general fuzziness, which would let one consonant reach half the
 * vault: a query of consonant initials, spaces ignored on both sides; and a last syllable the IME
 * has not finished, whose keys are a jamo prefix of the syllable plus the next one's initial (a
 * two-set keyboard shows that initial as a final). Ranges index the haystack's NFC form.
 *
 * Only the mark inside a row already drawn and short lists the page holds (settings, tasks) read
 * it; Rust ranks and filters the folder (`name_match::hangul`), and both copies answer the
 * committed parity corpus.
 */

const SYLLABLE_FIRST = 0xac00;
const SYLLABLE_LAST = 0xd7a3;
const JUNG_COUNT = 21;
const JONG_COUNT = 28;

const CHO = [
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

const JUNG = [
  "ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ",
  "ㅙ", "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ",
] as const;

/** Compatibility-jamo finals; index 0 is "no final". */
const JONG = [
  "", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ",
  "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

const CHO_SET: ReadonlySet<string> = new Set(CHO);

/** Clusters written as one code point but typed as two keys; splitting them lets the IME's state one keystroke earlier count as a prefix of the finished syllable. */
const CLUSTER_PARTS: Readonly<Record<string, readonly [string, string]>> = {
  "ㄳ": ["ㄱ", "ㅅ"],
  "ㄵ": ["ㄴ", "ㅈ"],
  "ㄶ": ["ㄴ", "ㅎ"],
  "ㄺ": ["ㄹ", "ㄱ"],
  "ㄻ": ["ㄹ", "ㅁ"],
  "ㄼ": ["ㄹ", "ㅂ"],
  "ㄽ": ["ㄹ", "ㅅ"],
  "ㄾ": ["ㄹ", "ㅌ"],
  "ㄿ": ["ㄹ", "ㅍ"],
  "ㅀ": ["ㄹ", "ㅎ"],
  "ㅄ": ["ㅂ", "ㅅ"],
  "ㅘ": ["ㅗ", "ㅏ"],
  "ㅙ": ["ㅗ", "ㅐ"],
  "ㅚ": ["ㅗ", "ㅣ"],
  "ㅝ": ["ㅜ", "ㅓ"],
  "ㅞ": ["ㅜ", "ㅔ"],
  "ㅟ": ["ㅜ", "ㅣ"],
  "ㅢ": ["ㅡ", "ㅣ"],
};

function isSyllable(code: number): boolean {
  return code >= SYLLABLE_FIRST && code <= SYLLABLE_LAST;
}

function pushSplit(out: string[], jamo: string): void {
  const parts = CLUSTER_PARTS[jamo];
  if (parts) {
    out.push(parts[0], parts[1]);
    return;
  }
  out.push(jamo);
}

/** One character as the keys that type it: a syllable becomes initial, medial and final with clusters split; anything else stays itself, so the comparison degrades to plain equality. */
function jamoOf(char: string): string[] {
  const code = char.codePointAt(0) ?? 0;
  if (!isSyllable(code)) return [char];
  const index = code - SYLLABLE_FIRST;
  const jong = index % JONG_COUNT;
  const jung = Math.floor(index / JONG_COUNT) % JUNG_COUNT;
  const cho = Math.floor(index / (JONG_COUNT * JUNG_COUNT));
  const out: string[] = [CHO[cho]!];
  pushSplit(out, JUNG[jung]!);
  if (jong > 0) pushSplit(out, JONG[jong]!);
  return out;
}

/**
 * Every Hangul syllable reduced to its initial consonant, every other character
 * left alone. Length is preserved one-for-one so an index into the result is an
 * index into the input.
 */
function toChosung(value: string): string {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    out += isSyllable(code) ? CHO[Math.floor((code - SYLLABLE_FIRST) / (JONG_COUNT * JUNG_COUNT))]! : char;
  }
  return out;
}

function isChosungQuery(value: string): boolean {
  let sawConsonant = false;
  for (const char of value) {
    if (char === " ") continue;
    if (!CHO_SET.has(char)) return false;
    sawConsonant = true;
  }
  return sawConsonant;
}

export interface HangulMatchRange {
  start: number;
  end: number;
}

/**
 * How many characters the keys that type `prefix` cover from `target` on: 1, or 2 when
 * they also take `next`'s initial, which a two-set keyboard shows as a final; 0 if none.
 */
function prefixReach(target: string, next: string, prefix: string): 0 | 1 | 2 {
  const targetJamo = jamoOf(target);
  const ownKeys = targetJamo.length;
  if (isSyllable(next.codePointAt(0) ?? 0)) targetJamo.push(jamoOf(next)[0]!);
  const prefixJamo = jamoOf(prefix);
  if (prefixJamo.length > targetJamo.length) return 0;
  for (let i = 0; i < prefixJamo.length; i += 1) {
    if (targetJamo[i] !== prefixJamo[i]) return 0;
  }
  return prefixJamo.length > ownKeys ? 2 : 1;
}

function containsHangul(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    // Syllables, plus the compatibility-jamo block an IME emits mid-syllable.
    if (isSyllable(code) || (code >= 0x3131 && code <= 0x3163)) return true;
  }
  return false;
}

function sameCharacter(a: string, b: string): boolean {
  return a === b || a.toLowerCase() === b.toLowerCase();
}

/**
 * Try a literal substring first; it ranks higher. O(|haystack| · |query|): each start compares up
 * to |query| characters of at most five keys.
 */
export function findHangulMatch(haystack: string, query: string): HangulMatchRange | null {
  const text = haystack.normalize("NFC");
  const needle = query.normalize("NFC").trim();
  if (needle === "" || text === "") return null;
  if (!containsHangul(needle)) return null;

  if (isChosungQuery(needle)) {
    const initials = toChosung(text);
    // Drop spaces from both sides, keeping a map back to where each surviving
    // initial sits in the original, so the highlight can span the space again.
    let packed = "";
    const origin: number[] = [];
    for (let i = 0; i < initials.length; i += 1) {
      const char = initials[i] ?? "";
      if (char === " ") continue;
      packed += char;
      origin.push(i);
    }
    const packedNeedle = needle.replace(/ /g, "");
    if (packedNeedle === "") return null;
    const hit = packed.indexOf(packedNeedle);
    if (hit === -1) return null;
    const start = origin[hit];
    const last = origin[hit + packedNeedle.length - 1];
    if (start === undefined || last === undefined) return null;
    return { start, end: last + 1 };
  }

  // Code units, not code points: Hangul lies in the BMP, so a code-unit range slices the string
  // the caller highlights; an astral character compares as a lone surrogate and never matches.
  const lastIndex = needle.length - 1;
  const limit = text.length - needle.length;
  for (let start = 0; start <= limit; start += 1) {
    let reach = 1;
    for (let offset = 0; offset <= lastIndex; offset += 1) {
      const target = text[start + offset] ?? "";
      const wanted = needle[offset] ?? "";
      reach =
        offset === lastIndex
          ? prefixReach(target, text[start + offset + 1] ?? "", wanted)
          : sameCharacter(target, wanted) ? 1 : 0;
      if (reach === 0) break;
    }
    if (reach > 0) return { start, end: start + lastIndex + reach };
  }
  return null;
}

const WORD_WEIGHT = 2;

/** Two letters weigh a word; so does one character of a script that writes a syllable or a word in it. */
function weightOf(char: string): number {
  return char.charCodeAt(0) < 0x80 || /\p{Ll}/u.test(char) ? 1 : WORD_WEIGHT;
}

/**
 * Where `text`, in NFC, says `query` with the spaces elsewhere: `find_across_spaces` in
 * `src-tauri/crates/name-match/src/hangul.rs`, so what is marked is what the ranking found.
 * O(|text| · |query|).
 */
export function findAcrossSpaces(text: string, query: string): HangulMatchRange | null {
  const wanted = query.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  if (wanted === "") return null;
  const spaced = wanted.includes(" ");
  const firstWeight = [...wanted.split(" ")[0]!].reduce((sum, char) => sum + weightOf(char), 0);
  if (spaced && firstWeight < WORD_WEIGHT) return null;
  let inside: HangulMatchRange | null = null;
  for (let start = 0; start < text.length; start += 1) {
    if (isSpace(text[start])) continue;
    const startsWord = start === 0 || isSpace(text[start - 1]);
    if (!startsWord && !(spaced && firstWeight > WORD_WEIGHT && inside === null)) continue;
    const found = crossedFrom(text, start, wanted);
    if (!found) continue;
    if (startsWord && (spaced || found.spaces > 0)) return { start, end: found.end };
    if (spaced && found.spaces === 0) inside ??= { start, end: found.end };
  }
  return inside;
}

function isSpace(char: string | undefined): boolean {
  return char !== undefined && /\s/.test(char);
}

function crossedFrom(text: string, start: number, wanted: string): { spaces: number; end: number } | null {
  let at = start;
  let spaces = 0;
  let weight = 0;
  for (let index = 0; index < wanted.length; index += 1) {
    const next = wanted[index]!;
    if (next === " ") {
      weight = 0;
      continue;
    }
    while (isSpace(text[at])) {
      at += 1;
      spaces += 1;
      weight = 0;
    }
    const target = text[at];
    if (target === undefined) return null;
    at += 1;
    weight += weightOf(next);
    if (sameCharacter(target, next)) continue;
    if (index < wanted.length - 1) return null;
    let ahead = at;
    while (isSpace(text[ahead])) ahead += 1;
    const reach = prefixReach(target, text[ahead] ?? "", next);
    if (reach === 0) return null;
    if (reach === 2) {
      spaces += ahead - at;
      at = ahead + 1;
    }
  }
  const endsWord = at === text.length || isSpace(text[at]);
  return weight >= WORD_WEIGHT || endsWord ? { spaces, end: at } : null;
}

export function hangulIncludes(haystack: string, query: string): boolean {
  return findHangulMatch(haystack, query) !== null;
}

export function hangulStartsWith(haystack: string, query: string): boolean {
  return findHangulMatch(haystack, query)?.start === 0;
}
