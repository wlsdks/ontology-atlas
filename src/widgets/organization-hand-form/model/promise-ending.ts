import { dayReady, missingBasis, missingSentence, type MissingAnswer } from '@/shared/lib/organization/hand-statement';
import { handRefusalOf, isFileChanged, rawFailure } from '@/shared/lib/organization/hand-write-failure';
import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The states that close a promise (`is_closed_state` in `shape.rs`), in the order the form offers them. */
export const PROMISE_OUTCOMES = ['done', 'dropped'] as const;
export type PromiseOutcome = (typeof PROMISE_OUTCOMES)[number];

/** A promise with no outcome yet, by its document. */
export interface OpenPromise {
  slug: string;
  title: string;
}

/** What became of the promise when its page has to read again: it has an outcome now, or an Undo took it back. */
export type PromiseChange = 'closed' | 'reopened';

export interface EndingDraft {
  outcome: PromiseOutcome | null;
  basis: HandBasis | null;
  /** The role that told it, for `said`. */
  by: string | null;
  when: string;
  sentence: string;
}

/** The first answer Record still waits for, in the form's order, or `null` once it is offered. */
export function endingMissing(draft: EndingDraft, today: string): MissingAnswer | null {
  if (draft.outcome === null) return 'outcome';
  return missingBasis(draft.basis, draft.by) ?? (dayReady(draft.when, today) ? missingSentence(draft.sentence) : 'when');
}

export type EndingField = 'basis' | 'by' | 'when' | 'sentence' | 'general';

export interface EndingRefusal {
  /** The message key under `organization`. */
  key: string;
  field: EndingField;
  /** The day of the promise's last record, which the chosen day comes before. */
  recordedOn: string | null;
  /** Another writer closed the promise first: recording again cannot succeed. */
  isAlreadyClosed: boolean;
  /** The raw refusal, under Details below a general sentence so a report carries it. */
  code: string | null;
}

const REFUSALS: Partial<Record<string, { key: string; field: EndingField }>> = {
  'already-closed': { key: 'promise.refusal.alreadyClosed', field: 'general' },
  'not-a-document': { key: 'promise.refusal.notADocument', field: 'general' },
  'claims-layout': { key: 'promise.refusal.claimsLayout', field: 'general' },
  basis: { key: 'map.hand.refusal.basis', field: 'basis' },
  speaker: { key: 'map.hand.refusal.speaker', field: 'by' },
  when: { key: 'map.hand.refusal.when', field: 'when' },
  sentence: { key: 'map.hand.refusal.sentence', field: 'sentence' },
  'changed-since': { key: 'map.hand.refusal.changedSince', field: 'general' },
  // Some files are written and could not be taken back: never the general "nothing was written".
  'half-written': { key: 'map.hand.refusal.halfWritten', field: 'general' },
};

/** The sentence and field a refusal of the write shows. */
export function readEndingRefusal(error: unknown, today: string): EndingRefusal {
  const shown = (key: string, field: EndingField, rest: Partial<EndingRefusal> = {}): EndingRefusal =>
    ({ key, field, recordedOn: null, isAlreadyClosed: false, code: null, ...rest });
  if (isFileChanged(error)) return shown('map.hand.refusal.fileChanged', 'general');
  const refusal = handRefusalOf(error);
  if (refusal?.code === 'newer-state') {
    // No day up to today comes after a record dated later than today: only the file can be put right.
    return refusal.detail > today
      ? shown('promise.refusal.recordedAhead', 'general', { recordedOn: refusal.detail })
      : shown('promise.refusal.newerState', 'when', { recordedOn: refusal.detail });
  }
  const known = refusal ? REFUSALS[refusal.code] : undefined;
  if (!refusal || !known) {
    return shown('map.hand.refusal.general', 'general', { code: rawFailure(error) });
  }
  return shown(known.key, known.field, { isAlreadyClosed: refusal.code === 'already-closed' });
}
