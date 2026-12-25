import type { VaultOperations } from '@/shared/contract/vault';
import { call, type SharedCode } from '@/shared/lib/atlas-client/call';

import { getTauriVaultRootPath } from './native-vault/tauri-vault-runtime';

/** The fetches of one file of a vault, written with `RecordOf` in `src-tauri/crates/granted-vault/src/record_reads.rs`. */
export type RecordFetch = {
  [Name in keyof VaultOperations]: 'vault-record-unreadable' extends VaultOperations[Name]['code'] ? Name : never;
}[keyof VaultOperations];

/**
 * Not known what the file holds, which is no vault without the file. `gone`: the whole folder is not there.
 * `code` is the failure's own, whose sentence says why.
 */
export type Untold = { kind: 'gone'; code: UntoldCode } | { kind: 'unreadable'; code: UntoldCode };
type UntoldCode = VaultOperations[RecordFetch]['code'] | SharedCode;

/** One file of the open folder as Rust tells it. Never rejects; a folder without a path has no file. */
export async function toldRecord<Name extends RecordFetch>(
  name: Name,
  handle: FileSystemDirectoryHandle,
): Promise<VaultOperations[Name]['output'] | { kind: 'absent' } | Untold> {
  const vaultPath = getTauriVaultRootPath(handle);
  if (!vaultPath) return { kind: 'absent' };
  const reply = await call<RecordFetch>(name, { vaultPath });
  if (reply.kind === 'ok') return reply.value;
  const { code } = reply.failure;
  return { kind: code === 'vault-missing' ? 'gone' : 'unreadable', code };
}

/** A word Rust tells in kebab-case, as the files the page writes spell it. */
export type FileWord<Word extends string> = Word extends `${infer First}-${infer Rest}` ? `${First}${Capitalize<FileWord<Rest>>}` : Word;

export const fileWord = <Word extends string>(word: Word) =>
  word.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase()) as FileWord<Word>;
