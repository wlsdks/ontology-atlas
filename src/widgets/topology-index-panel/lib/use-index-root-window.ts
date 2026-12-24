import { useCallback, useEffect, useMemo, useRef } from "react";
import type { OntologyTreeNode } from "@/entities/knowledge-graph";
import { useWindowedRows } from "@/shared/lib/list-rows/use-windowed-rows";

/** A top-level row before it is measured: one step of the 36px control ladder. */
const ROOT_ROW_ESTIMATE_PX = 36;
const FIRST_RENDER_ROOTS = 40;

function renderedRow(list: HTMLElement | null, nodeId: string): HTMLElement | null {
  for (const row of list?.querySelectorAll<HTMLElement>("[data-index-row]") ?? []) {
    if (row.dataset.indexRow === nodeId) return row;
  }
  return null;
}

/**
 * Only the top-level rows in view are in the DOM (`useWindowedRows`): hundreds of parentless concepts
 * made the INDEX most of its page (6,497 elements at 12,000 concepts). A row outside the window is
 * scrolled in before it is focused or shown; open branches render whole. A tuple, so the ref stays a ref to the lint.
 */
export function useIndexRootWindow(roots: readonly OntologyTreeNode[]) {
  const [range, listRef, scrollToRoot] = useWindowedRows<HTMLDivElement>({
    count: roots.length,
    estimate: ROOT_ROW_ESTIMATE_PX,
    initialRows: FIRST_RENDER_ROOTS,
  });
  /** Every row's top-level ancestor, open or not; O(tree) once per tree. */
  const rootIndexById = useMemo(() => {
    const index = new Map<string, number>();
    roots.forEach((root, rootIndex) => {
      const stack = [root];
      while (stack.length > 0) {
        const entry = stack.pop() as OntologyTreeNode;
        if (index.has(entry.node.id)) continue;
        index.set(entry.node.id, rootIndex);
        stack.push(...entry.children);
      }
    });
    return index;
  }, [roots]);
  /** A row asked for while it was not rendered, and what to do with it once it is. */
  const pendingRef = useRef<{ nodeId: string; act: (row: HTMLElement) => void } | null>(null);

  /** Whether the list holds the row; one outside the window is scrolled in first. */
  const reach = useCallback(
    (nodeId: string, act: (row: HTMLElement) => void): boolean => {
      const row = renderedRow(listRef.current, nodeId);
      if (row) {
        pendingRef.current = null;
        act(row);
        return true;
      }
      const rootIndex = rootIndexById.get(nodeId);
      if (rootIndex === undefined) return false;
      pendingRef.current = { nodeId, act };
      scrollToRoot(rootIndex);
      return true;
    },
    [listRef, rootIndexById, scrollToRoot],
  );
  const focusRow = useCallback((nodeId: string) => void reach(nodeId, (row) => row.focus()), [reach]);
  /** Scrolls the row into view by the least and leaves focus where it is; false when the list does not hold it. */
  const showRow = useCallback((nodeId: string) => reach(nodeId, (row) => row.scrollIntoView?.({ block: "nearest" })), [reach]);

  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    const row = renderedRow(listRef.current, pending.nodeId);
    if (!row) return;
    pendingRef.current = null;
    pending.act(row);
  });

  const tabStopFor = useCallback(
    (activeRowId: string | null): string | null => {
      if (activeRowId === null) return null;
      const rootIndex = rootIndexById.get(activeRowId);
      if (rootIndex === undefined || (rootIndex >= range.start && rootIndex < range.end)) return activeRowId;
      return roots[range.start]?.node.id ?? activeRowId;
    },
    [rootIndexById, roots, range.end, range.start],
  );

  return [range, listRef, focusRow, tabStopFor, showRow] as const;
}
