import type { OverviewAnswer, OverviewClaim } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** One standing answer with the claims that still say it, oldest first. */
export interface ComparedAnswer {
  answer: OverviewAnswer;
  claims: OverviewClaim[];
}

/** One claim as a row: which answer it gives. */
export interface ComparedClaim {
  claim: OverviewClaim;
  /** The place of its answer among the answers. */
  at: number;
}

/** A claim without a day would stand last; the crate sets one aside before it gets here. */
const LAST = '\uffff';
const dayOf = (claim: OverviewClaim) => claim.when || LAST;
const byDay = (a: OverviewClaim, b: OverviewClaim) => (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : 0);

/**
 * The answers side by side, in the order each was first given, so one that is said again keeps its
 * column. A claim somebody ruled out, or that ended by `today`, no longer speaks for its answer.
 */
export function comparedAnswers(answers: readonly OverviewAnswer[], today: string): ComparedAnswer[] {
  return answers
    .filter(({ standing }) => standing)
    .map((answer) => ({ answer, claims: answer.claims.filter(({ ruledOut, until }) => ruledOut === null && (until === null || until > today)).sort(byDay) }))
    .sort((a, b) => (a.claims[0] && b.claims[0] ? byDay(a.claims[0], b.claims[0]) : a.claims[0] ? -1 : b.claims[0] ? 1 : 0));
}

/** The rows drawn before anybody asks for more. */
const CLAIMS_SHOWN = 4;

/**
 * Every claim, oldest first, and which of them are drawn unasked: all of four or fewer, and of more
 * the newest of each answer, then the newest of the rest.
 */
export function claimRows(answers: readonly ComparedAnswer[]): { rows: ComparedClaim[]; earlier: ReadonlySet<ComparedClaim> } {
  const rows = answers.flatMap(({ claims }, at) => claims.map((claim): ComparedClaim => ({ claim, at }))).sort((a, b) => byDay(a.claim, b.claim));
  if (rows.length <= CLAIMS_SHOWN) return { rows, earlier: new Set() };
  const newestFirst = [...rows].reverse();
  const shown = new Set(answers.map((_, at) => newestFirst.find((row) => row.at === at)).filter((row) => row !== undefined));
  for (const row of newestFirst) if (shown.size < CLAIMS_SHOWN) shown.add(row);
  return { rows, earlier: new Set(rows.filter((row) => !shown.has(row))) };
}

/** How wide a text reads: a Hangul, Han or kana letter is one, any other half. */
function readingWidth(text: string): number {
  let width = 0;
  for (const letter of text) width += /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(letter) ? 1 : 0.5;
  return width;
}

/** Short answers stand large with their press beside them; one long one, or a fourth, sets them all as text. */
export function answersStandLarge(answers: readonly string[]): boolean {
  return answers.length <= 3 && answers.every((answer) => readingWidth(answer) <= 12);
}

const DAYS_COLUMN = 144;
const ANSWER_COLUMN = 200;

/** Whether `count` answers stand side by side in `width` pixels: two to four, each with its room. */
export function answersFitAcross(count: number, width: number): boolean {
  return count <= 4 && width >= DAYS_COLUMN + count * ANSWER_COLUMN;
}

const isDigit = (letter: string | undefined) => letter !== undefined && /\d/.test(letter);

/** Whether the figure that starts or ends here goes on: `2` is not said by `12`, `2,000` or `2.5`. */
function insideFigure(text: string, start: number, end: number): boolean {
  const goesOn = (edge: number, step: 1 | -1) => isDigit(text[edge]) || (/[.,]/.test(text[edge] ?? '') && isDigit(text[edge + step]));
  return (isDigit(text[start]) && goesOn(start - 1, -1)) || (isDigit(text[end - 1]) && goesOn(end, 1));
}

/**
 * The quote cut where it says the answer letter for letter, whatever its case: what stands before,
 * the answer as quoted, and what follows. `null` when no wording is there, so nothing is marked.
 */
export function answerInQuote(quote: string, wordings: readonly string[]): [string, string, string] | null {
  const text = quote.normalize('NFC');
  const lower = text.toLowerCase();
  // A letter whose lower case is longer would shift every place after it.
  if (lower.length !== text.length) return null;
  for (const wording of wordings) {
    const wanted = wording.normalize('NFC').trim().toLowerCase();
    if (!wanted) continue;
    for (let at = lower.indexOf(wanted); at >= 0; at = lower.indexOf(wanted, at + 1)) {
      const end = at + wanted.length;
      if (!insideFigure(lower, at, end)) return [text.slice(0, at), text.slice(at, end), text.slice(end)];
    }
  }
  return null;
}
