/**
 * Korean particles: pick one when it can be known, show both only when it cannot. Both are kept only
 * when the last character is neither a Hangul syllable nor a digit (for example Latin letters),
 * where no final consonant can be derived.
 */

/** Particle pairs selected by whether the preceding word ends in a final consonant: [with, without]. */
const PAIRS = {
  object: ["을", "를"],
  subject: ["이", "가"],
  topic: ["은", "는"],
  with: ["과", "와"],
  direction: ["으로", "로"],
} as const;

export type JosaKind = keyof typeof PAIRS;

const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;
/** Jongseong index 8 is rieul (U+11AF). Only the directional pair treats it as no final consonant. */
const JONG_RIEUL = 8;

/**
 * For a name ending in a digit, the final consonant follows **how the digit is
 * read aloud**: 0, 1, 3, 6, 7, and 8 have one;
 * 2, 4, 5 and 9 do not.
 */
const DIGIT_HAS_BATCHIM: Record<string, boolean> = {
  "0": true,
  "1": true,
  "2": false,
  "3": true,
  "4": false,
  "5": false,
  "6": true,
  "7": true,
  "8": true,
  "9": false,
};

/** These digits' Korean names end in rieul. */
const DIGITS_READ_WITH_RIEUL = new Set(["1", "7", "8"]);

interface Batchim {
  has: boolean | null;
  rieul: boolean;
}

function readBatchim(word: string): Batchim {
  const trimmed = word.trim();
  if (trimmed === "") return { has: null, rieul: false };
  const last = trimmed.at(-1)!;
  const code = last.codePointAt(0)!;
  if (code >= HANGUL_FIRST && code <= HANGUL_LAST) {
    const jong = (code - HANGUL_FIRST) % 28;
    return { has: jong !== 0, rieul: jong === JONG_RIEUL };
  }
  const digit = DIGIT_HAS_BATCHIM[last];
  if (digit !== undefined) return { has: digit, rieul: DIGITS_READ_WITH_RIEUL.has(last) };
  return { has: null, rieul: false };
}

/** Latin letters whose Korean names end in a consonant (엘, 엠, 엔, 알); of these l and r end in rieul. */
const LETTERS_WITH_BATCHIM = /[lmnr]$/i;

/**
 * The particle after a file name. An extension is read letter by letter (`.md` 엠디, `.html` 에이치티엠엘),
 * so its last letter decides; a name without one follows `josa`.
 */
export function fileNameJosa(name: string, kind: JosaKind): string {
  if (!/\.[a-z0-9]*[a-z]$/i.test(name)) return josa(name, kind);
  const [withBatchim, withoutBatchim] = PAIRS[kind];
  if (!LETTERS_WITH_BATCHIM.test(name)) return withoutBatchim;
  return kind === "direction" && /[lr]$/i.test(name) ? withoutBatchim : withBatchim;
}

/**
 * Chooses the particle to follow `word`, falling back to the both-forms shape
 * (both alternatives) when it cannot be decided.
 *
 * It returns **only the particle** — joining it to the name is the caller's job
 * (`{name}{josa}` in the i18n message), so messages in other languages can skip
 * this value entirely.
 */
export function josa(word: string, kind: JosaKind): string {
  const [withBatchim, withoutBatchim] = PAIRS[kind];
  const { has, rieul } = readBatchim(word);
  if (has === null) return `${withBatchim}(${withoutBatchim})`;
  if (kind === "direction" && rieul) return withoutBatchim;
  return has ? withBatchim : withoutBatchim;
}
