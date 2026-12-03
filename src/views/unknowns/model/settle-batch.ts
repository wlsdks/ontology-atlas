import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/** One settle turn reads at most this many lines: the replay held its accuracy at twelve. */
export const SETTLE_BATCH_LIMIT = 12;

/** The Not read yet rows one turn takes: the selected concept's first, then the list's order. */
export function settleBatch(rows: readonly RecordedUnknown[], selectedSlug: string | null): RecordedUnknown[] {
  const unread = rows.filter((row) => row.state === 'unread');
  const first = selectedSlug === null ? [] : unread.filter((row) => row.slug === selectedSlug);
  const rest = unread.filter((row) => row.slug !== selectedSlug);
  return [...first, ...rest].slice(0, SETTLE_BATCH_LIMIT);
}
