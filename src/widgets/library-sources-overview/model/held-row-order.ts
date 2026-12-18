import type { TableGrouping, TableRow, TableSort } from "@/shared/lib/open-vault/library-protocol";

/** The order rows are drawn in, held between re-sorts; rows that join in between go to the end. */
export interface HeldOrder {
  keys: readonly string[];
  grouping: TableGrouping;
  /** The header press it answers; another press takes the order Rust gives for it. */
  sort: TableSort;
}

/** `previous` itself when `keys` are the same, so an unchanged re-sort does not re-render. */
export function holdOrder(previous: HeldOrder, keys: readonly string[]): HeldOrder {
  if (keys.length === previous.keys.length && keys.every((key, i) => key === previous.keys[i])) return previous;
  return { ...previous, keys };
}

/** `rows` in the order of `keys`: a row with no key yet goes last, a key with no row is skipped. */
export function rowsInHeldOrder(rows: readonly TableRow[], keys: readonly string[]): TableRow[] {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const ordered: TableRow[] = [];
  for (const key of keys) {
    const row = byKey.get(key);
    if (row) {
      ordered.push(row);
      byKey.delete(key);
    }
  }
  for (const row of byKey.values()) ordered.push(row);
  return ordered;
}
