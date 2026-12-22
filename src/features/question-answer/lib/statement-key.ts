import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/** A row as a later read finds it again: by document and sentence, since its line moves with edits. */
export function statementKey(row: Pick<RecordedUnknown, 'slug' | 'statement'>): string {
  return `${row.slug}\u0000${row.statement}`;
}
