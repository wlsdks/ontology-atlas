import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/** One settle turn reads at most this many lines: the replay held its accuracy at twelve. */
export const SETTLE_BATCH_LIMIT = 12;

/** A row as a later read finds it again: by document and sentence, since its line moves with edits. */
export function statementKey(row: Pick<RecordedUnknown, 'slug' | 'statement'>): string {
  return `${row.slug}\u0000${row.statement}`;
}

/** The documents a person reserved (`review_state: human_decides`): no writer may change them. */
export function reservedDocuments(rows: readonly RecordedUnknown[]): ReadonlySet<string> {
  const reserved = new Set<string>();
  for (const row of rows) if (row.state === 'raised') reserved.add(row.slug);
  return reserved;
}

/**
 * The Not read yet rows one turn takes: the selected concept's first, then the list's order, and
 * rows an earlier turn sent back unchanged (`setAside`, by `statementKey`) after every other, so
 * pressing again reads the next rows. A reserved document's rows are never taken.
 */
export function settleBatch(
  rows: readonly RecordedUnknown[],
  selectedSlug: string | null,
  setAside: ReadonlySet<string> = new Set(),
): RecordedUnknown[] {
  const reserved = reservedDocuments(rows);
  const unread = rows.filter((row) => row.state === 'unread' && !reserved.has(row.slug));
  const rank = (row: RecordedUnknown) => (setAside.has(statementKey(row)) ? 2 : 0) + (row.slug === selectedSlug ? 0 : 1);
  // `Array.prototype.sort` is stable, so the list's order holds within each rank.
  return unread.sort((left, right) => rank(left) - rank(right)).slice(0, SETTLE_BATCH_LIMIT);
}
