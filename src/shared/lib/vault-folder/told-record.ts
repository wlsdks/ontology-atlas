import type { VaultOperations } from '@/shared/contract/vault';
import { call } from '@/shared/lib/atlas-client/call';

import { getTauriVaultRootPath } from './native-vault/tauri-vault-runtime';

/** The fetches of one file of a vault, written with `RecordOf` in `src-tauri/src/vault/record_reads.rs`. */
export type RecordFetch = {
  [Name in keyof VaultOperations]: 'vault-record-unreadable' extends VaultOperations[Name]['code'] ? Name : never;
}[keyof VaultOperations];

/** Not known what the file holds, which is no vault without the file. `gone`: the whole folder is not there. */
type Untold = { kind: 'gone' } | { kind: 'unreadable' };

/** One file of the open folder as Rust tells it. Never rejects; a folder without a path has no file. */
export async function toldRecord<Name extends RecordFetch>(
  name: Name,
  handle: FileSystemDirectoryHandle,
): Promise<VaultOperations[Name]['output'] | { kind: 'absent' } | Untold> {
  const vaultPath = getTauriVaultRootPath(handle);
  if (!vaultPath) return { kind: 'absent' };
  const reply = await call<RecordFetch>(name, { vaultPath });
  if (reply.kind === 'ok') return reply.value;
  return { kind: reply.failure.code === 'vault-missing' ? 'gone' : 'unreadable' };
}

/** A word Rust tells in kebab-case, as the files the page writes spell it. */
export type FileWord<Word extends string> = Word extends `${infer First}-${infer Rest}` ? `${First}${Capitalize<FileWord<Rest>>}` : Word;

export const fileWord = <Word extends string>(word: Word) =>
  word.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase()) as FileWord<Word>;
