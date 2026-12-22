import { useCallback, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type Ref, type RefObject } from "react";
import { useTranslations } from "use-intl";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";

import { folderBesideName, groupByFolder } from "../../lib/folder-groups";
import { fileItems } from "../../lib/list-items";
import { isLate, isTicked, type Ticks } from "../../model/ticks";
import { ListHeading, ListLine } from "../ListLine";
import { useListWindow } from "../use-list-window";
import { FileRow } from "./FileRow";
import { useLeavingRows } from "./use-leaving-rows";

const NAME_OF = /[^/]*$/;
const nameOf = (path: string) => NAME_OF.exec(path)?.[0] ?? path;

/** The keys `useRovingRows` moves on: each brings the file it reaches to the top of the lines. */
const MOVES = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"]);

export interface ListHandle {
  /** Brings the row into sight when it is out of it. */
  show: (key: string) => void;
  focus: (key: string) => void;
}

/** Every changed file under its folder; only those near the screen are drawn. */
export function FileList({ ref, rows, ticks, stalePaths, inView, isActing, room, floor, scrollRef, onTick, onOpen, onRead }: {
  ref?: Ref<ListHandle>;
  rows: readonly GitChangedRow[];
  ticks: Ticks;
  stalePaths: ReadonlySet<string>;
  inView: string | null;
  /** The person's own act runs: rows that leave now were taken by it. */
  isActing: boolean;
  room: number;
  /** What covers the column's foot, so a row is never brought behind it. */
  floor: number;
  scrollRef: RefObject<HTMLElement | null>;
  onTick: (path: string, on: boolean) => void;
  onOpen: (path: string) => void;
  /** Enter: the reading goes on from the file's own heading. */
  onRead: (path: string) => void;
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
  const paths = useMemo(() => rows.map((row) => row.path), [rows]);
  const lines = drawn.map((line) => {
    if (line.item.kind !== "row") return { ...line, row: null, folder: "" };
    const row = rows[line.item.index]!;
    return { ...line, row, folder: folderBesideName(row.path, headingOfRow[line.item.index] ?? null) };
  });
  const leaving = useLeavingRows({ listRef, scrollRef, drawn: lines, keys: paths, isActing });
  const showRow = useCallback((index: number) => showItem(itemOfRow[index] ?? 0), [showItem, itemOfRow]);
  const { onKeyDown, onRowFocus, tabIndexOf } = useRovingRows({ count: rows.length, listRef, scrollToRow: showRow, rendered });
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
      onOpen(rows[index]!.path);
    },
    [onRowFocus, onOpen, rows],
  );
  const open = useCallback((index: number) => onOpen(rows[index]!.path), [onOpen, rows]);
  const read = useCallback((index: number) => onRead(rows[index]!.path), [onRead, rows]);
  const intent = useFocusIntent();
  useImperativeHandle(ref, () => {
    const placeOf = (path: string) => rows.findIndex((row) => row.path === path);
    return {
      show: (path) => {
        const index = placeOf(path);
        if (index !== -1) showRow(index);
      },
      focus: (path) => {
        const index = placeOf(path);
        if (index === -1) return;
        showRow(index);
        intent.focus(() => listRef.current?.querySelector<HTMLElement>(`[data-row-index="${index}"]`), { preventScroll: true });
      },
    };
  }, [rows, showRow, listRef, intent]);

  return (
    <ul
      ref={listRef}
      aria-label={t("files.title")}
      data-testid="git-files"
      onKeyDown={onKey}
      onBlur={() => setFocused(null)}
      className="relative transition-none"
      style={{ height }}
    >
      {lines.map(({ item, key, top, row, folder }) => {
        if (item.kind === "heading") {
          return <ListHeading key={key} data-line={key} top={top} height={item.height} text={item.text} className="pl-7 font-mono @max-[1036px]/git:pl-6.5" />;
        }
        if (item.kind === "gap" || !row) return <ListLine key={key} aria-hidden top={top} height={item.height} />;
        return (
          <FileRow
            key={key}
            row={row}
            index={item.index}
            count={rows.length}
            top={top}
            height={item.height}
            folder={folder}
            isNameUnique={timesNamed.get(nameOf(row.path)) === 1}
            ticked={isTicked(ticks, row)}
            late={isLate(ticks, row)}
            stale={stalePaths.has(row.path)}
            isInView={row.path === inView}
            room={room}
            tabIndex={tabIndexOf(item.index)}
            onTick={onTick}
            onOpen={open}
            onRead={read}
            onFocus={onFocus}
          />
        );
      })}
      {leaving.map(({ item, key, top, row, folder }) =>
        row ? (
          <FileRow
            key={`leaving ${key}`}
            isLeaving
            row={row}
            index={-1}
            count={0}
            top={top}
            height={item.height}
            folder={folder}
            isNameUnique
            ticked
            late={false}
            stale={false}
            isInView={false}
            room={room}
            tabIndex={-1}
            onTick={onTick}
            onOpen={open}
            onRead={read}
            onFocus={onFocus}
          />
        ) : null,
      )}
    </ul>
  );
}
