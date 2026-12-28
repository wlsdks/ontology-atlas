import { useCallback, useEffect, useRef, type ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";

import type { ListItem } from "../../lib/list-items";
import { useListWindow } from "../use-list-window";
import { useFoldMotion } from "./use-fold-motion";

export interface DrawnLine {
  item: ListItem;
  key: React.Key;
  top: number;
  height: number;
}

/** What a list does for the arrows, which walk all lists of the sidebar as one. */
export interface SideReach {
  /** The row with the tab stop, by its place among all rows of the sidebar. */
  stop: number;
  hasFocus: boolean;
  /** Tells how a row of this list is brought into view, by the list's name. */
  register: (list: string, show: ((row: number) => void) | null) => void;
}

/** One list of the sidebar, as high as its lines, which scrolls by itself where it is given less room. */
export function SideList({ name, label, memory, items, reach, folded, className, children }: {
  name: string;
  label: string;
  /** Names the place it was left at. */
  memory: string;
  items: readonly ListItem[];
  reach: SideReach;
  /** Changes with each press that folds or unfolds, and with nothing else. */
  folded: number;
  className?: string;
  children: (line: DrawnLine, tabIndex: number, isLeaving: boolean) => ReactNode;
}) {
  const { stop, hasFocus, register } = reach;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const keptScroll = useKeptScroll(memory, scrollRef);
  const stopItem = items.findIndex((item) => item.kind === "row" && item.index === stop);
  const { listRef, height, drawn, rendered, showItem } = useListWindow(items, scrollRef, hasFocus && stopItem !== -1 ? stopItem : null);
  const lines = drawn.flatMap(({ item, key, top }) => (item.kind === "gap" ? [] : [{ item, key, top, height: item.height }]));
  const leaving = useFoldMotion(listRef, lines, folded);

  const show = useCallback((row: number) => showItem(Math.max(0, items.findIndex((item) => item.kind === "row" && item.index === row))), [items, showItem]);
  useEffect(() => {
    register(name, show);
    return () => register(name, null);
  }, [register, name, show]);

  /** The stop may have been scrolled away: the nearest drawn row carries it, so Tab still lands here. */
  const drawnStop = stopItem === -1 ? -1 : rendered ? Math.min(Math.max(stop, rendered.start), rendered.end - 1) : stop;
  return (
    <div ref={keptScroll} data-side-list={name} className={cn("relative min-h-0 flex-[0_1_auto] overflow-y-auto overscroll-contain [scrollbar-width:none]", className)}>
      <ul ref={listRef} aria-label={label} className="relative transition-none" style={{ height }}>
        {lines.map((line) => children(line, line.item.kind === "row" && line.item.index === drawnStop ? 0 : -1, false))}
        {leaving.map((line) => children(line, -1, true))}
      </ul>
    </div>
  );
}
