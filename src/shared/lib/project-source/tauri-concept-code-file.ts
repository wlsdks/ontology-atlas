import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';
import type { LinkedCodeFile } from '@/shared/lib/open-vault/evidence-protocol';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';

/**
 * Asks the person for the code file of the concept at `slug` and answers where it is under
 * the concept's code folder, `null` when they cancelled. Rejects with `code-reader-outside` or
 * `code-reader-secret` for a file no concept may name (`src-tauri/crates/connected-code/src/code_reader/linked_file.rs`).
 */
export async function pickConceptCodeFile(at: OpenVaultIdentity, slug: string, dialogTitle: string): Promise<LinkedCodeFile | null> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return invoke<LinkedCodeFile | null>('concept_code_file_pick', { at, slug, dialogTitle });
}
