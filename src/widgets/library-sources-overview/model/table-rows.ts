import type { TableColumn, TableSort } from "@/shared/lib/open-vault/library-protocol";

/** The rows that need a page most, first. */
export const DEFAULT_SOURCE_SORT: TableSort = { column: "waiting", descending: true };

/** A first press sorts names A to Z and numbers most first; a second press on the same header reverses it. */
export function nextSourceSort(current: TableSort, column: TableColumn): TableSort {
  return { column, descending: current.column === column ? !current.descending : column !== "name" };
}
