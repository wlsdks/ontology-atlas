import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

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

/** How the sentence's length is counted: NFC, spaces squashed, ends trimmed, characters not code units. */
export function sentenceLength(sentence: string): number {
  return [...sentence.normalize('NFC').replace(ENDS, '').replace(SPACES, ' ')].length;
}

/** The characters of the sentence besides spaces: what its shortest length is counted in. */
function sentenceShownChars(sentence: string): number {
  return [...sentence.replace(SPACES, '')].length;
}

/**
 * How a person may say they know a relation: told (by one of the folder's roles) or saw it. Never
 * `written`: paper is what the organization wrote, read from its documents. With no role in the
 * folder there is nobody to have been told by, so only "saw it" is offered.
 */
export function basisChoices(roleCount: number): HandBasis[] {
  return roleCount > 0 ? ['said', 'seen'] : ['seen'];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/u;

export interface RelationDraft {
  /** The chosen relation's index among the offered ones, or `null` before a choice. */
  option: number | null;
  basis: HandBasis | null;
  /** The role that told it, for `said`. */
  by: string | null;
  when: string;
  sentence: string;
}

/** Whether the form can pass the write's own checks, so Add relation is offered only then. */
export function relationDraftReady(draft: RelationDraft, today: string): boolean {
  if (draft.option === null || draft.basis === null) return false;
  if (draft.basis === 'said' && (!draft.by || !DATE.test(draft.when) || draft.when > today)) return false;
  if (LINE_BREAK.test(draft.sentence.replace(ENDS, ''))) return false;
  return sentenceShownChars(draft.sentence) >= SENTENCE_MIN_CHARS && sentenceLength(draft.sentence) <= SENTENCE_MAX_CHARS;
}
