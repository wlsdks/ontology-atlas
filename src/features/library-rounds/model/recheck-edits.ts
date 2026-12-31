import type { RecheckConcept } from '@/entities/library-round';
import { bodyStartOffset } from '@/shared/lib/document-prose';

/** A sentence of a document as the agent found it, and the text it would put in its place. */
export type RecheckEdit = NonNullable<RecheckConcept['edits']>[number];
export type ProposedEdit = Pick<RecheckEdit, 'passage' | 'replacement'>;

const EDITS_MAX = 3;
const EDIT_MAX_CHARS = 2000;
/** A heading, a table row or a fence: no sentence a person reads as one. */
const NOT_A_SENTENCE = /^\s*(#|\||```|~~~|---)/m;

/** Where `passage` stands in the body of `text`; `null` unless it stands there exactly once. */
function onlyPlace(text: string, passage: string): number | null {
  const at = text.indexOf(passage, bodyStartOffset(text));
  return at < 0 || text.indexOf(passage, at + 1) >= 0 ? null : at;
}

/** `text` with each edit made; `null` when a passage no longer stands in it exactly once. */
export function withEdits(text: string, edits: readonly ProposedEdit[]): string | null {
  let edited = text;
  for (const { passage, replacement } of edits) {
    const at = onlyPlace(edited, passage);
    if (at === null) return null;
    edited = edited.slice(0, at) + replacement + edited.slice(at + passage.length);
  }
  return edited;
}

/** Without the mark of a bullet, which stays where it is in the document. */
const wordsOf = (line: string) => line.trim().replace(/^[-*+] +/, '');

function isSentence(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= EDIT_MAX_CHARS && !/\n\s*\n/.test(value) && !NOT_A_SENTENCE.test(value);
}

/** Those of an answer's `edits` a person could accept in `text`, in their order. */
export function acceptableEdits(text: string, answered: unknown): ProposedEdit[] {
  if (!Array.isArray(answered)) return [];
  const kept: ProposedEdit[] = [];
  for (const each of answered as readonly ({ passage?: unknown; replacement?: unknown } | null)[]) {
    const [passage, replacement] = [each?.passage, each?.replacement];
    if (kept.length === EDITS_MAX || !isSentence(passage) || !isSentence(replacement) || passage === replacement) continue;
    const edit = { passage: wordsOf(passage), replacement: wordsOf(replacement) };
    if (onlyPlace(text, edit.passage) !== null && withEdits(text, [...kept, edit]) !== null) kept.push(edit);
  }
  return kept;
}
