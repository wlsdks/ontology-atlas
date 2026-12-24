import { useMemo, type Ref, type RefObject } from "react";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";

import { documentNameOf } from "../../lib/document-name";
import { nameOf } from "../../lib/file-names";
import { folderBesideName, groupByFolder } from "../../lib/folder-groups";
import { fileItems } from "../../lib/list-items";
import { isLate, isTicked, type Ticks } from "../../model/ticks";
import { ListHeading, ListLine } from "../ListLine";
import { FileRow } from "./FileRow";
import { useFileRows, type ListHandle } from "./use-file-rows";
import { useLeavingRows } from "./use-leaving-rows";

/** Every changed file under its folder; only those near the screen are drawn. */
export function FileList({ ref, label, rows, names, ticks, stalePaths, inView, isActing, room, floor, scrollRef, goesIn, onTick, onOpen, onRead }: {
  ref?: Ref<ListHandle>;
  label: string;
  rows: readonly GitChangedRow[];
  /** What the reader calls the open folder's documents, by path. */
  names: ReadonlyMap<string, string>;
  /** `null` while no file can be chosen: rows to read, without a tick. */
  ticks: Ticks | null;
  stalePaths: ReadonlySet<string>;
  inView: string | null;
  /** The person's own act runs: rows that leave now were taken by it. */
  isActing: boolean;
  room: number;
  /** What covers the column's foot, so a row is never brought behind it. */
  floor: number;
  scrollRef: RefObject<HTMLElement | null>;
  /** Beside a merge: whether its commit takes a file, which each row then says at its end. */
  goesIn?: (row: GitChangedRow) => boolean;
  onTick?: (path: string, on: boolean) => void;
  onOpen: (path: string) => void;
  /** Enter: the reading goes on from the file's own heading. */
  onRead: (path: string) => void;
}) {
  const { items, headingOfRow } = useMemo(() => {
    const groups = groupByFolder(rows);
    const lines = fileItems(groups, (index) => rows[index]!.path);
    const headings: (string | null)[] = [];
    for (const { heading, start, end } of groups) for (let index = start; index < end; index += 1) headings[index] = heading;
    return { items: lines, headingOfRow: headings };
  }, [rows]);
  const timesNamed = useMemo(() => {
    const times = new Map<string, number>();
    for (const row of rows) times.set(nameOf(row.path), (times.get(nameOf(row.path)) ?? 0) + 1);
    return times;
  }, [rows]);

  const paths = useMemo(() => rows.map((row) => row.path), [rows]);
  const { listRef, height, drawn, onKey, onFocus, onBlur, tabIndexOf, open, read } = useFileRows({ ref, paths, items, scrollRef, floor, onOpen, onRead });
  const lines = drawn.map((line) => {
    if (line.item.kind !== "row") return { ...line, row: null, folder: "" };
    const row = rows[line.item.index]!;
    return { ...line, row, folder: folderBesideName(row.path, headingOfRow[line.item.index] ?? null) };
  });
  const leaving = useLeavingRows({ listRef, scrollRef, drawn: lines, keys: paths, isActing });

  return (
    <ul
      ref={listRef}
      aria-label={label}
      data-testid="git-files"
      onKeyDown={onKey}
      onBlur={onBlur}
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
            documentName={documentNameOf(row, names)}
            isNameUnique={timesNamed.get(nameOf(row.path)) === 1}
            hasTick={ticks !== null}
            ticked={ticks === null ? goesIn?.(row) !== false : isTicked(ticks, row)}
            late={ticks !== null && isLate(ticks, row)}
            stale={stalePaths.has(row.path)}
            atFinish={goesIn && (goesIn(row) ? "goesIn" : "leftOut")}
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
            documentName={documentNameOf(row, names)}
            isNameUnique
            hasTick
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
