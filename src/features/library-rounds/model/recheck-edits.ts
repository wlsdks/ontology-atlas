import type { RecheckConcept } from '@/entities/library-round';
import { spelledOutInProse } from '@/shared/lib/agent-chat/spelled-out';
import { bodyStartOffset } from '@/shared/lib/document-prose';

/** A sentence of a document as the agent found it, and the text it would put in its place. */
export type RecheckEdit = NonNullable<RecheckConcept['edits']>[number];
export type ProposedEdit = Pick<RecheckEdit, 'passage' | 'replacement'>;

const EDITS_MAX = 3;
const EDIT_MAX_CHARS = 2000;
const FENCE = /^\s*(?:[-*+] +|> *)*(?:```|~~~)/;
/** A heading, a table row, a fence or a comment: no sentence a person reads as one. */
const NOT_A_SENTENCE = /^\s*(?:[-*+] +|\d+[.)] +|> *)*(?:#{1,6}(?:\s|$)|\||```|~~~|-{3,}\s*$|={3,}\s*$)|<!--|-->/m;
/** Two of these run text on past what the person was shown. */
const BLANK_LINE = /\n\s*\n/;

/** Where `passage` stands in the body of `text`; `null` unless it stands there exactly once. */
function onlyPlace(text: string, passage: string): number | null {
  const at = text.indexOf(passage, bodyStartOffset(text));
  return at < 0 || text.indexOf(passage, at + 1) >= 0 ? null : at;
}

/** `text` with each edit made where its passage stands in `text`; `null` when one does not stand there exactly once, or two share words. */
export function withEdits(text: string, edits: readonly ProposedEdit[]): string | null {
  const placed: (ProposedEdit & { at: number })[] = [];
  for (const edit of edits) {
    const at = onlyPlace(text, edit.passage);
    if (at === null) return null;
    placed.push({ ...edit, at });
  }
  placed.sort((one, other) => one.at - other.at);
  let edited = '';
  let done = 0;
  for (const { at, passage, replacement } of placed) {
    if (at < done) return null;
    edited += text.slice(done, at) + replacement;
    done = at + passage.length;
  }
  return edited + text.slice(done);
}

/** Without the mark of a bullet, which stays where it is in the document. */
const wordsOf = (line: string) => line.trim().replace(/^[-*+] +/, '');

function isSentence(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= EDIT_MAX_CHARS && !BLANK_LINE.test(value) && !NOT_A_SENTENCE.test(value) && !NOT_A_SENTENCE.test(wordsOf(value));
}

/** Whether the lines `passage` stands in are sentences too: none a heading or a row, none in a block of code or a comment. */
function standsInProse(text: string, passage: string): boolean {
  const at = onlyPlace(text, passage)!;
  const start = text.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = text.indexOf('\n', at + passage.length);
  if (NOT_A_SENTENCE.test(text.slice(start, lineEnd < 0 ? text.length : lineEnd))) return false;
  const before = text.slice(bodyStartOffset(text), start);
  const isInCode = before.split('\n').filter((line) => FENCE.test(line)).length % 2 === 1;
  return !isInCode && before.lastIndexOf('<!--') <= before.lastIndexOf('-->');
}

/** Whether a person sees every character of the new words. */
const hidesNothing = (words: string) => spelledOutInProse(words) === words;

const isShownWhole = ({ passage, replacement }: ProposedEdit): boolean => isSentence(passage) && isSentence(replacement) && hidesNothing(replacement);

/** Whether a person sees every edit whole: what is read back from the folder is no more trusted than an answer. */
export const areShownWhole = (edits: readonly ProposedEdit[]): boolean => edits.length <= EDITS_MAX && edits.every(isShownWhole);

/** Those of an answer's `edits` a person could accept in `text`, in their order. */
export function acceptableEdits(text: string, answered: unknown): ProposedEdit[] {
  if (!Array.isArray(answered)) return [];
  const kept: ProposedEdit[] = [];
  for (const each of answered as readonly ({ passage?: unknown; replacement?: unknown } | null)[]) {
    const [passage, replacement] = [each?.passage, each?.replacement];
    if (kept.length === EDITS_MAX || !isSentence(passage) || !isSentence(replacement)) continue;
    const edit = { passage: wordsOf(passage), replacement: wordsOf(replacement) };
    if (edit.passage === edit.replacement || !isShownWhole(edit) || withEdits(text, [...kept, edit]) === null || !standsInProse(text, edit.passage)) continue;
    kept.push(edit);
  }
  return kept;
}
