import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import type { OpenVaultIdentity } from './open-vault-protocol';
import type { CodeEntry, ValidationAnswer, ValidationQuestion } from './validation-protocol';

/** The answer to one kind of question. */
export type ValidationAnswerTo<Type extends ValidationQuestion['type']> = Extract<ValidationAnswer, { type: Type }>;

/**
 * What is wrong with, or unsaid in, the folder held at `at`, and the only caller of
 * `open_vault_validation` (`src-tauri/crates/vault-screens/src/open_vault/validation.rs`). Rejects with an
 * `OpenVaultError` code, `note-unknown`, `note-unread` or `too-many-notes`, or `no-runtime` outside
 * the app. A question that names notes goes through `askInParts`.
 */
export function askValidation<Question extends ValidationQuestion>(
  at: OpenVaultIdentity,
  ask: Question,
): Promise<ValidationAnswerTo<Question['type']>> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke<ValidationAnswerTo<Question['type']>>('open_vault_validation', { at, ask });
}

/**
 * The code file the concept `slug` starts in and the lines its document cites there, read from the
 * file as it stands now; `null` for a document that names no code.
 */
export function codeEntryOfOpenVault(at: OpenVaultIdentity, slug: string): Promise<CodeEntry | null> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke<CodeEntry | null>('open_vault_line_cite', { at, slug });
}
