import { handRefusalOf, isFileChanged, rawFailure } from '@/shared/lib/organization/hand-write-failure';
import { missingBasis, missingSentence, type MissingAnswer } from '@/shared/lib/organization/hand-statement';
import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** Which side of its value a target is met on. */
export type TargetBound = 'at_most' | 'at_least';

/** What the target form asks: the side and the number, the judged day if any, how it is known, one sentence. */
export interface TargetDraft {
  bound: TargetBound;
  /** The number as typed. */
  value: string;
  /** The day the target is judged on; empty when not given. */
  judged: string;
  basis: HandBasis | null;
  /** The role that told it, for `said`. */
  by: string | null;
  sentence: string;
}

/**
 * The first answer Set target still waits for, or `null` once it is offered: something typed for the number (whether it is a plain number is
 * the write's to say, beside the field), how it is known, and one sentence. The judged day is
 * optional and may be any day, past or coming.
 */
export function targetDraftMissing(draft: TargetDraft): MissingAnswer | null {
  if (draft.value.trim() === '') return 'value';
  return missingBasis(draft.basis, draft.by) ?? missingSentence(draft.sentence);
}

/** Where in the target form a refusal is shown: beside the field it is about, or under the whole form. */
export type TargetField = 'bound' | 'value' | 'judged' | 'basis' | 'by' | 'sentence' | 'general';

/** A refusal in the target form: the message key under `organization`, its field, and the raw code for a general one. */
export interface TargetRefusal {
  key: string;
  field: TargetField;
  /** The raw refusal, under Details below a general sentence so a report carries it. */
  code: string | null;
}

/**
 * Each code the target command answers (`docs/features/organization.md`, "Setting a target by
 * hand"): the four only this form can meet in its own words, the ones a value shares in the value
 * form's, and the ones every hand write shares in the Map's.
 */
const REFUSALS: Partial<Record<string, { key: string; field: TargetField }>> = {
  'not-a-measure': { key: 'measures.setTarget.refusal.notAMeasure', field: 'general' },
  'has-target': { key: 'measures.setTarget.refusal.hasTarget', field: 'general' },
  bound: { key: 'measures.setTarget.refusal.bound', field: 'bound' },
  'judged-day': { key: 'measures.setTarget.refusal.judgedDay', field: 'judged' },
  'not-a-document': { key: 'measures.addValue.refusal.notADocument', field: 'general' },
  'not-a-goal': { key: 'measures.addValue.refusal.notAGoal', field: 'general' },
  'not-a-number': { key: 'measures.addValue.refusal.notANumber', field: 'value' },
  'written-by-hand': { key: 'measures.addValue.refusal.writtenByHand', field: 'basis' },
  'claims-layout': { key: 'measures.addValue.refusal.claimsLayout', field: 'general' },
  basis: { key: 'map.hand.refusal.basis', field: 'basis' },
  speaker: { key: 'map.hand.refusal.speaker', field: 'by' },
  sentence: { key: 'map.hand.refusal.sentence', field: 'sentence' },
  'changed-since': { key: 'map.hand.refusal.changedSince', field: 'general' },
  // Some files are written and could not be taken back: never the general "nothing was written".
  'half-written': { key: 'map.hand.refusal.halfWritten', field: 'general' },
};

/** The sentence and field a refusal of the target command shows. */
export function readTargetRefusal(error: unknown): TargetRefusal {
  if (isFileChanged(error)) return { key: 'map.hand.refusal.fileChanged', field: 'general', code: null };
  const known = REFUSALS[handRefusalOf(error)?.code ?? ''];
  if (known) return { ...known, code: null };
  return { key: 'map.hand.refusal.general', field: 'general', code: rawFailure(error) };
}
