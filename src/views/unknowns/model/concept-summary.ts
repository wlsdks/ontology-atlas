import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/** The other rows one concept records, in the reader's order: the rest of its uncertainty section. */
export function conceptSiblings(rows: readonly RecordedUnknown[], row: RecordedUnknown): RecordedUnknown[] {
  return rows.filter((other) => other.slug === row.slug && other !== row);
}
