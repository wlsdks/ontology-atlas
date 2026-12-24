import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { TableGrouping, TableRow, TableSort } from "@/shared/lib/open-vault/library-protocol";

import { holdOrder, rowsInHeldOrder, type HeldOrder } from "../model/held-row-order";
import { pollAgain } from "@/shared/lib/scheduling/delays";

/** While rows are still arriving they re-order at most this often. */
const ARRIVAL_RESORT_MS = 500;

/**
 * The rows in a held order. `rows` come in the order Rust sorts them by `sort`, which is taken on a
 * header press, a group switch, or (throttled) while rows are still arriving; rows
 * that appear in between join at the end.
 */
export function useHeldRowOrder({
  rows,
  sort,
  grouping,
  isCurrent,
  arriving,
}: {
  rows: readonly TableRow[];
  /** The sort and grouping `rows` answer. */
  sort: TableSort;
  grouping: TableGrouping;
  /** `rows` are of the sources as they stand. */
  isCurrent: boolean;
  arriving: boolean;
}): readonly TableRow[] {
  const [order, setOrder] = useState<HeldOrder>({ keys: [], grouping, sort });
  const resort = useCallback(() => {
    setOrder((previous) => holdOrder(previous, rows.map((row) => row.key)));
  }, [rows]);
  // A header press, a grouping switch and the first rows counted set the order before they paint.
  if (order.grouping !== grouping || order.sort.column !== sort.column || order.sort.descending !== sort.descending
    || (order.keys.length === 0 && rows.length > 0)) {
    setOrder({ keys: rows.map((row) => row.key), grouping, sort });
  }
  const lastArrivalSort = useRef(0);
  // The read's end re-sorts once, so the last rows to arrive are sorted too.
  const wasArriving = useRef(arriving);
  const sortWhenCurrent = useRef(false);
  useEffect(() => {
    if (wasArriving.current && !arriving) sortWhenCurrent.current = true;
    wasArriving.current = arriving;
    if (sortWhenCurrent.current && isCurrent) {
      sortWhenCurrent.current = false;
      resort();
    }
  }, [arriving, isCurrent, resort]);
  useEffect(() => {
    if (!arriving) return undefined;
    const wait = Math.max(0, lastArrivalSort.current + ARRIVAL_RESORT_MS - performance.now());
    const id = pollAgain(() => {
      lastArrivalSort.current = performance.now();
      resort();
    }, wait);
    return () => id();
  }, [arriving, resort]);

  return useMemo(() => (order.keys.length === 0 ? rows : rowsInHeldOrder(rows, order.keys)), [order.keys, rows]);
}
