import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';
import { zoneOffsets } from '@/shared/lib/zone-offsets';

import type { LibraryQuestion, LibraryReader, LibraryReply } from './library-protocol';
import type { OpenVaultIdentity } from './open-vault-protocol';

/** What each question is answered with; `rows` may find its base forgotten. */
export type LibraryAnswer<Asks extends LibraryQuestion['asks']> = Extract<
  LibraryReply,
  { answers: Asks extends 'rows' ? 'rows' | 'base-forgotten' : Asks }
>;

/**
 * Asks Rust about the Library of the folder held at `at`: the only caller of `open_vault_library`
 * (`src-tauri/crates/vault-screens/src/open_vault/library.rs`). Rejects with an `OpenVaultError` code, or `no-runtime`
 * outside the app.
 */
export function askOpenVaultLibrary<Question extends LibraryQuestion>(
  at: OpenVaultIdentity,
  language: string,
  question: Question,
): Promise<LibraryAnswer<Question['asks']>> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke('open_vault_library', { at, reader: libraryReader(language), question });
}

/** When, where and in which language the Library is read now. */
function libraryReader(language: string): LibraryReader {
  const nowMs = Date.now();
  return { nowMs, zone: zoneOffsets(nowMs), language };
}
