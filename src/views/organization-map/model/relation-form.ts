import { basisReady, dayReady, sentenceReady } from '@/shared/lib/organization/hand-statement';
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

/** Whether the form can pass the write's own checks, so Add relation is offered only then. */
export function relationDraftReady(draft: RelationDraft, today: string): boolean {
  if (draft.option === null || !basisReady(draft.basis, draft.by)) return false;
  if (draft.basis === 'said' && !dayReady(draft.when, today)) return false;
  return sentenceReady(draft.sentence);
}
