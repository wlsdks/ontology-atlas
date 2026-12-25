import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';

/**
 * Asks the person for the code file of the concept at `slug` and answers its path under the
 * concept's code folder, `null` when they cancelled. Rejects with `code-reader-outside` or
 * `code-reader-secret` for a file no concept may name (`src-tauri/src/app_shell/concept_code_file.rs`).
 */
export async function pickConceptCodeFile(at: OpenVaultIdentity, slug: string, dialogTitle: string): Promise<string | null> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return invoke<string | null>('concept_code_file_pick', { at, slug, dialogTitle });
}
