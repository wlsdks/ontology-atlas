import { handRefusalOf, isFileChanged, rawFailure } from '@/shared/lib/organization/hand-write-failure';

/**
 * A hand write's refusal, read for a person. Each command refuses with the string
 * `organization-hand-<code>` or `organization-hand-<code>: <detail>` (`docs/features/organization.md`,
 * "Making, changing and removing by hand"); `organization-file-changed` means the folder moved under the write and the call
 * may be made again. Every code maps to one sentence in the message files; a code this map does not
 * know, and the judge's own codes, read as the general sentence with the raw refusal under Details.
 */

/** Where in a form a refusal is shown: beside the field it is about, or under the whole form. */
export type RefusalField = 'type' | 'title' | 'relation' | 'basis' | 'by' | 'when' | 'sentence' | 'general';

/** The key under `organization.map.hand.refusal` for each code a person can be told about. */
const SENTENCES = {
  type: 'type',
  title: 'title',
  'title-taken': 'titleTaken',
  basis: 'basis',
  'written-by-hand': 'writtenByHand',
  speaker: 'speaker',
  when: 'when',
  sentence: 'sentence',
  'not-a-document': 'notADocument',
  relation: 'relation',
  same: 'same',
  'claims-layout': 'claimsLayout',
  'no-free-name': 'noFreeName',
  'changed-since': 'changedSince',
  'undo-linked': 'undoLinked',
  // Some files are written and could not be taken back: never the general "nothing was written".
  'half-written': 'halfWritten',
} as const satisfies Record<string, string>;

/**
 * The judge's order rules, which read other documents: a relation made by hand that breaks one is
 * refused as `judged` with the rule's code, and is told in the rule's own words.
 */
const ORDER_SENTENCES = {
  'part-of-ring': 'partOfRing',
  'then-across-processes': 'thenAcrossProcesses',
  'then-with-own-process': 'thenWithOwnProcess',
} as const satisfies Record<string, string>;

export type RefusalSentence = (typeof SENTENCES)[keyof typeof SENTENCES] | (typeof ORDER_SENTENCES)[keyof typeof ORDER_SENTENCES] | 'fileChanged' | 'general' | 'undoGeneral';

/** The first order rule among a `judged` refusal's problems (`<code> <location>; …`). */
function orderSentence(detail: string): RefusalSentence | null {
  for (const problem of detail.split(';')) {
    const code = problem.trim().split(' ')[0] ?? '';
    const sentence = (ORDER_SENTENCES as Record<string, RefusalSentence>)[code];
    if (sentence) return sentence;
  }
  return null;
}

const FIELDS: Partial<Record<string, RefusalField>> = {
  type: 'type',
  title: 'title',
  'title-taken': 'title',
  'no-free-name': 'title',
  basis: 'basis',
  'written-by-hand': 'basis',
  speaker: 'by',
  when: 'when',
  sentence: 'sentence',
  'not-a-document': 'relation',
  relation: 'relation',
  same: 'relation',
};

export interface HandRefusal {
  /** The sentence's key under `organization.map.hand.refusal`. */
  sentence: RefusalSentence;
  field: RefusalField;
  /** The raw refusal, under Details below a general sentence so a report carries it. */
  code: string | null;
  /** For `title-taken`: the slug of the document already carrying the title. */
  taken: string | null;
}

/**
 * The sentence, field and code a refusal shows. `undo`: the refusal came from Undo, whose general
 * sentence says nothing was changed rather than nothing was written.
 */
export function readHandRefusal(error: unknown, options: { undo?: boolean } = {}): HandRefusal {
  const raw = rawFailure(error);
  const general: RefusalSentence = options.undo ? 'undoGeneral' : 'general';
  if (isFileChanged(error)) return { sentence: 'fileChanged', field: 'general', code: null, taken: null };
  const refusal = handRefusalOf(error);
  const order = refusal?.code === 'judged' ? orderSentence(refusal.detail) : null;
  if (order) return { sentence: order, field: 'relation', code: null, taken: null };
  const sentence = refusal ? (SENTENCES as Record<string, RefusalSentence>)[refusal.code] : undefined;
  if (!refusal || !sentence) return { sentence: general, field: 'general', code: raw, taken: null };
  const { code, detail } = refusal;
  return { sentence, field: FIELDS[code] ?? 'general', code: null, taken: code === 'title-taken' && detail ? detail : null };
}
