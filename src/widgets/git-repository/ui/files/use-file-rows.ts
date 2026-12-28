import { useCallback, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type Ref, type RefObject } from "react";

import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";

import type { ListItem } from "../../lib/list-items";
import { useListWindow } from "../use-list-window";

/** The keys `useRovingRows` moves on: each brings the file it reaches to the top of the lines. */
const MOVES = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"]);

export interface ListHandle {
  /** Brings the row into sight when it is out of it. */
  show: (key: string) => void;
  focus: (key: string) => void;
}

/** One list of files as one tab stop, of which only the rows near the screen are drawn. `paths` in row order. */
export function useFileRows({ ref, paths, items, scrollRef, floor, onOpen, onRead }: {
  ref?: Ref<ListHandle>;
  paths: readonly string[];
  items: readonly ListItem[];
  scrollRef: RefObject<HTMLElement | null>;
  floor: number;
  onOpen: (path: string) => void;
  onRead: (path: string) => void;
}) {
  const itemOfRow = useMemo(() => {
    const places: number[] = [];
    for (const [place, item] of items.entries()) if (item.kind === "row") places[item.index] = place;
    return places;
  }, [items]);
  /** The row that has the keyboard's focus now, which stays drawn while the list scrolls away from it. */
  const [focused, setFocused] = useState<number | null>(null);
  const { listRef, height, drawn, rendered, showItem } = useListWindow(items, scrollRef, focused === null ? null : (itemOfRow[focused] ?? null), { floor });
  const showRow = useCallback((index: number) => showItem(itemOfRow[index] ?? 0), [showItem, itemOfRow]);
  const { onKeyDown, onRowFocus, tabIndexOf } = useRovingRows({ count: paths.length, listRef, scrollToRow: showRow, rendered });
  const movedByKey = useRef(false);
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    movedByKey.current = MOVES.has(event.key);
    onKeyDown(event);
  };
  const onFocus = useCallback(
    (index: number) => {
      setFocused(index);
      onRowFocus(index);
      if (!movedByKey.current) return;
      movedByKey.current = false;
      onOpen(paths[index]!);
    },
    [onRowFocus, onOpen, paths],
  );
  const open = useCallback((index: number) => onOpen(paths[index]!), [onOpen, paths]);
  const read = useCallback((index: number) => onRead(paths[index]!), [onRead, paths]);
  const intent = useFocusIntent();
  useImperativeHandle(ref, () => ({
    show: (path) => {
      const index = paths.indexOf(path);
      if (index !== -1) showRow(index);
    },
    focus: (path) => {
      const index = paths.indexOf(path);
      if (index === -1) return;
      showRow(index);
      intent.focus(() => listRef.current?.querySelector<HTMLElement>(`[data-row-index="${index}"]`), { preventScroll: true });
    },
  }), [paths, showRow, listRef, intent]);

  return { listRef, height, drawn, onKey, onFocus, onBlur: () => setFocused(null), tabIndexOf, open, read };
}
