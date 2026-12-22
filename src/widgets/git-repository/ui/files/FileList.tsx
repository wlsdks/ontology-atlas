import { useCallback, useMemo, useState, type RefObject } from "react";
import { useTranslations } from "use-intl";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";

import { folderBesideName, groupByFolder } from "../../lib/folder-groups";
import { fileItems } from "../../lib/list-items";
import { isLate, isTicked, type Ticks } from "../../model/ticks";
import { ListHeading, ListLine } from "../ListLine";
import { useListWindow } from "../use-list-window";
import { FileRow } from "./FileRow";

const NAME_OF = /[^/]*$/;
const nameOf = (path: string) => NAME_OF.exec(path)?.[0] ?? path;

/** Every changed file under its folder; only those near the screen are drawn. */
export function FileList({ rows, ticks, stalePaths, inView, room, floor, scrollRef, onTick, onOpen }: {
  rows: readonly GitChangedRow[];
  ticks: Ticks;
  stalePaths: ReadonlySet<string>;
  inView: string | null;
  room: number;
  /** What covers the column's foot, so a row is never brought behind it. */
  floor: number;
  scrollRef: RefObject<HTMLElement | null>;
  onTick: (path: string, on: boolean) => void;
  onOpen: (path: string) => void;
}) {
  const t = useTranslations("atlasGit");
  const { items, itemOfRow, headingOfRow } = useMemo(() => {
    const groups = groupByFolder(rows);
    const lines = fileItems(groups, (index) => rows[index]!.path);
    const places: number[] = [];
    for (const [place, line] of lines.entries()) if (line.kind === "row") places[line.index] = place;
    const headings: (string | null)[] = [];
    for (const { heading, start, end } of groups) for (let index = start; index < end; index += 1) headings[index] = heading;
    return { items: lines, itemOfRow: places, headingOfRow: headings };
  }, [rows]);
  const timesNamed = useMemo(() => {
    const times = new Map<string, number>();
    for (const row of rows) times.set(nameOf(row.path), (times.get(nameOf(row.path)) ?? 0) + 1);
    return times;
  }, [rows]);

  /** The row that has the keyboard's focus now, which stays drawn while the list scrolls away from it. */
  const [focused, setFocused] = useState<number | null>(null);
  const { listRef, height, drawn, rendered, showItem } = useListWindow(items, scrollRef, focused === null ? null : (itemOfRow[focused] ?? null), floor);
  const showRow = useCallback((index: number) => showItem(itemOfRow[index] ?? 0), [showItem, itemOfRow]);
  const { onKeyDown, onRowFocus, tabIndexOf } = useRovingRows({ count: rows.length, listRef, scrollToRow: showRow, rendered });
  const onFocus = useCallback(
    (index: number) => {
      setFocused(index);
      onRowFocus(index);
    },
    [onRowFocus],
  );
  const open = useCallback((index: number) => onOpen(rows[index]!.path), [onOpen, rows]);

  return (
    <ul
      ref={listRef}
      aria-label={t("files.title")}
      data-testid="git-files"
      onKeyDown={onKeyDown}
      onBlur={() => setFocused(null)}
      className="relative"
      style={{ height }}
    >
      {drawn.map(({ item, key, top }) => {
        if (item.kind === "heading") {
          return <ListHeading key={key} top={top} height={item.height} text={item.text} className="pl-7 font-mono @max-[1036px]/git:pl-6.5" />;
        }
        if (item.kind === "gap") return <ListLine key={key} aria-hidden top={top} height={item.height} />;
        const row = rows[item.index]!;
        return (
          <FileRow
            key={key}
            row={row}
            index={item.index}
            count={rows.length}
            top={top}
            height={item.height}
            folder={folderBesideName(row.path, headingOfRow[item.index] ?? null)}
            isNameUnique={timesNamed.get(nameOf(row.path)) === 1}
            ticked={isTicked(ticks, row)}
            late={isLate(ticks, row)}
            stale={stalePaths.has(row.path)}
            isInView={row.path === inView}
            room={room}
            tabIndex={tabIndexOf(item.index)}
            onTick={onTick}
            onOpen={open}
            onFocus={onFocus}
          />
        );
      })}
    </ul>
  );
}
