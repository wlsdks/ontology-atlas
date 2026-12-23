import { handRefusalOf, isFileChanged, rawFailure } from '@/shared/lib/organization/hand-write-failure';
import { dayReady, missingBasis, missingSentence, type MissingAnswer } from '@/shared/lib/organization/hand-statement';
import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** What the value form asks: the number as typed, the day, how it is known, the cases, one sentence. */
export interface ValueDraft {
  /** The measure's name; typed only for a goal that has no measure yet. */
  name: string;
  value: string;
  when: string;
  /** The number of cases, as typed; empty when not given. */
  sample: string;
  basis: HandBasis | null;
  /** The role that told it, for `said`. */
  by: string | null;
  sentence: string;
}

/**
 * The first answer Add still waits for, in the form's order, or `null` once it is offered: a name,
 * something typed for the number (whether it is a plain number is the write's to say, beside the
 * field), a day up to today, how it is known, one sentence.
 */
export function valueDraftMissing(draft: ValueDraft, today: string): MissingAnswer | null {
  if (draft.name.trim() === '') return 'name';
  if (draft.value.trim() === '') return 'value';
  if (!dayReady(draft.when, today)) return 'when';
  return missingBasis(draft.basis, draft.by) ?? missingSentence(draft.sentence);
}

/** Where in the value form a refusal is shown: beside the field it is about, or under the whole form. */
export type ValueField = 'name' | 'value' | 'when' | 'sample' | 'basis' | 'by' | 'sentence' | 'general';

/** A refusal in the value form: the message key under `organization`, its field, and the raw code for a general one. */
export interface ValueRefusal {
  key: string;
  field: ValueField;
  /** The raw refusal, under Details below a general sentence so a report carries it. */
  code: string | null;
}

/**
 * Each code the value command answers (`docs/features/organization.md`, "Adding a value by hand"):
 * the four only this form can get wrong and the reading's own words under `measures.addValue`,
 * the codes a relation shares with it in the Map's words.
 */
const REFUSALS: Partial<Record<string, { key: string; field: ValueField }>> = {
  'not-a-document': { key: 'measures.addValue.refusal.notADocument', field: 'general' },
  'not-a-goal': { key: 'measures.addValue.refusal.notAGoal', field: 'general' },
  'measure-name': { key: 'measures.addValue.refusal.measureName', field: 'name' },
  'not-a-number': { key: 'measures.addValue.refusal.notANumber', field: 'value' },
  sample: { key: 'measures.addValue.refusal.sample', field: 'sample' },
  'written-by-hand': { key: 'measures.addValue.refusal.writtenByHand', field: 'basis' },
  'claims-layout': { key: 'measures.addValue.refusal.claimsLayout', field: 'general' },
  basis: { key: 'map.hand.refusal.basis', field: 'basis' },
  speaker: { key: 'map.hand.refusal.speaker', field: 'by' },
  when: { key: 'map.hand.refusal.when', field: 'when' },
  sentence: { key: 'map.hand.refusal.sentence', field: 'sentence' },
  'changed-since': { key: 'map.hand.refusal.changedSince', field: 'general' },
  // Some files are written and could not be taken back: never the general "nothing was written".
  'half-written': { key: 'map.hand.refusal.halfWritten', field: 'general' },
};

/** The sentence and field a refusal of the value command, or of its Undo, shows. */
export function readValueRefusal(error: unknown, options: { undo?: boolean } = {}): ValueRefusal {
  if (isFileChanged(error)) return { key: 'map.hand.refusal.fileChanged', field: 'general', code: null };
  const known = REFUSALS[handRefusalOf(error)?.code ?? ''];
  if (known) return { ...known, code: null };
  return { key: options.undo ? 'map.hand.refusal.undoGeneral' : 'map.hand.refusal.general', field: 'general', code: rawFailure(error) };
}
