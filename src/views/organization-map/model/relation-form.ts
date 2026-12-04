import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** A quote's bounds, in visible characters once spaces are squashed, as the write checks them. */
export const SENTENCE_MIN_CHARS = 4;
export const SENTENCE_MAX_CHARS = 200;
/** The counter appears this close to the end. */
export const SENTENCE_COUNTER_FROM = 160;

/** How the sentence is counted: spaces squashed, ends trimmed, characters not code units. */
export function sentenceLength(sentence: string): number {
  return [...sentence.trim().replace(/\s+/gu, ' ')].length;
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
  if (/[\r\n]/u.test(draft.sentence)) return false;
  const length = sentenceLength(draft.sentence);
  return length >= SENTENCE_MIN_CHARS && length <= SENTENCE_MAX_CHARS;
}
