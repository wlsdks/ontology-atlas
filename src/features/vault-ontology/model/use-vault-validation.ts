import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import type { ProblemCounts } from '@/shared/lib/open-vault/validation-protocol';
import { useFolderAnswer } from './use-folder-answer';

const askCounts = (at: OpenVaultIdentity) => askValidation(at, { type: 'counts' });

/**
 * How many problems the open folder has, by the count an agent reads in `list_concepts`; `null`
 * until Rust answers. One answer for the map's row, the Settings caption and the folder's condition.
 * Nothing is asked while `isShown` is false.
 */
export function useVaultProblemCounts(isShown = true): ProblemCounts | null {
  return useFolderAnswer<ProblemCounts>('problem counts', askCounts, isShown);
}
