import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/**
 * What a person states by hand in an organization folder, a relation on the Map or a measure's
 * value on Measures, rests on the same three answers: how they know it, which day, and one
 * sentence. These are the write's own checks (`hand_write.rs`), so a form offers its Add button
 * only once the write would pass them.
 */

/**
 * A quote's bounds as the write (`sentence_of` in `hand_write.rs`) checks them: at least this many
 * characters besides spaces, and at most this many once spaces are squashed.
 */
export const SENTENCE_MIN_CHARS = 4;
export const SENTENCE_MAX_CHARS = 200;
/** The counter appears this close to the end. */
export const SENTENCE_COUNTER_FROM = 160;

/** Rust's `char::is_whitespace` (Unicode White_Space), which JavaScript's `\s` does not quite match. */
const SPACE = '\\t\\n\\v\\f\\r \\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000';
const SPACES = new RegExp(`[${SPACE}]+`, 'gu');
const ENDS = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, 'gu');
/** The line breaks the write refuses in a sentence. */
const LINE_BREAK = /[\n\r\v\f\u0085\u2028\u2029]/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** How the sentence's length is counted: NFC, spaces squashed, ends trimmed, characters not code units. */
export function sentenceLength(sentence: string): number {
  return [...sentence.normalize('NFC').replace(ENDS, '').replace(SPACES, ' ')].length;
}

/** Whether the sentence can be a quote: one line, four characters besides spaces, at most 200. */
export function sentenceReady(sentence: string): boolean {
  if (LINE_BREAK.test(sentence.replace(ENDS, ''))) return false;
  return [...sentence.replace(SPACES, '')].length >= SENTENCE_MIN_CHARS && sentenceLength(sentence) <= SENTENCE_MAX_CHARS;
}

/**
 * How a person may say they know something: told (by one of the folder's roles) or saw it. Never
 * `written`: paper is what the organization wrote, read from its documents. With no role in the
 * folder there is nobody to have been told by, so only "saw it" is offered.
 */
export function basisChoices(roleCount: number): HandBasis[] {
  return roleCount > 0 ? ['said', 'seen'] : ['seen'];
}

/** Whether "how you know" is answered: a basis, and for `said` the role that told it. */
export function basisReady(basis: HandBasis | null, by: string | null): boolean {
  return basis === 'seen' || (basis === 'said' && Boolean(by));
}

/** An answer a form still waits for: its line under `organization.map.hand.missing`. */
export type MissingAnswer = 'outcome' | 'relation' | 'name' | 'value' | 'when' | 'basis' | 'by' | 'sentence' | 'sentenceLong';

/** What "how you know" still lacks, or `null`. */
export function missingBasis(basis: HandBasis | null, by: string | null): MissingAnswer | null {
  if (basisReady(basis, by)) return null;
  return basis === 'said' ? 'by' : 'basis';
}

/** What the sentence still lacks, or `null`. */
export function missingSentence(sentence: string): MissingAnswer | null {
  if (sentenceReady(sentence)) return null;
  return sentenceLength(sentence) > SENTENCE_MAX_CHARS ? 'sentenceLong' : 'sentence';
}

/** Whether `when` is a day the write takes: a date, not after `today`. */
export function dayReady(when: string, today: string): boolean {
  return DATE.test(when) && when <= today;
}
