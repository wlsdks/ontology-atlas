import { dayReady, missingBasis, missingSentence, type MissingAnswer } from '@/shared/lib/organization/hand-statement';
import type { HandBasis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

export interface RelationDraft {
  /** The chosen relation's index among the offered ones, or `null` before a choice. */
  option: number | null;
  basis: HandBasis | null;
  /** The role that told it, for `said`. */
  by: string | null;
  when: string;
  sentence: string;
}

/** The first answer the write's own checks would miss, or `null` once Add relation is offered. */
export function relationDraftMissing(draft: RelationDraft, today: string): MissingAnswer | null {
  if (draft.option === null) return 'relation';
  const basis = missingBasis(draft.basis, draft.by);
  if (basis) return basis;
  if (draft.basis === 'said' && !dayReady(draft.when, today)) return 'when';
  return missingSentence(draft.sentence);
}
