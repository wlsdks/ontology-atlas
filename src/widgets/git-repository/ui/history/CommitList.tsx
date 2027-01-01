import { useCallback, useEffect, useImperativeHandle, useMemo, useState, type CSSProperties, type KeyboardEvent, type Ref, type RefObject } from "react";
import { useTranslations } from "use-intl";

import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";

import { commitItems, COMMIT_HEIGHT, placeOfLine } from "../../lib/list-items";
import { ownLane } from "../../lib/own-lane";
import type { LaneInk } from "../../lib/tree/inks";
import { LANE_MIDDLE, LANE_STEP, type Stroke } from "../../lib/tree/lanes";
import { canOpen, eachChangeOnce, landedRows } from "../../lib/landed-rows";
import { readSubject } from "../../lib/read-subject";
import { useMergedCommits } from "../../model/use-merged-commits";
import type { PastCommits } from "../../model/use-past-commits";
import type { ListHandle } from "../files/use-file-rows";
import { CutLine, DayLine, StayingHeading } from "../ListLine";
import { Lanes } from "../tree/Lanes";
import { useListWindow } from "../use-list-window";
import { CommitRow, RestRow } from "./CommitRow";
import { useDayWords } from "./use-day-words";
import { useReturn, type SearchReturn } from "./use-return";

/** Fewer commits than this below the last drawn one ask for the next page. */
const ROWS_AHEAD = 40;
/** Kept, so that a row is drawn again only where something in it changes. */
const INSETS = [false, true].flatMap((isLast) => [false, true].map((isFirst) => ({ isFirst, isLast })));

/** The commits of one branch that are read, or what a search found, with the same rows as the branch tree. A line over a search's answer says how many were found. */
export function CommitList({ ref, vaultPath, fork, upstream, past, line: whole = null, ownName, opened, room, scrollRef, returnTo, onReturned, onOpen, onNearEnd }: {
  ref?: Ref<Pick<ListHandle, "focus">>;
  vaultPath: string;
  /** Where these commits left the default branch, by its name; `null` where there is no such place among them. */
  fork: { hash: string; against: string } | null;
  /** Where the remote's branch stood at the last fetch. */
  upstream: { name: string; hash: string } | null;
  past: PastCommits;
  /** All of them stand on the line of one branch, in its ink. */
  line?: LaneInk | null;
  /** The name this repository commits with: on two hundred rows it says nothing. */
  ownName: string | null;
  opened: string | null;
  room: number;
  scrollRef: RefObject<HTMLElement | null>;
  returnTo: SearchReturn | null;
  onReturned: () => void;
  onOpen: (hash: string) => void;
  onNearEnd: () => void;
}) {
  const t = useTranslations("atlasGit");
  const dayWords = useDayWords();
  const { query, more } = past;
  // GitHub may write the same name in other capitals on the merges it makes.
  const isOwn = (author: string) => author.toLowerCase() === ownName?.toLowerCase();
  const commits = useMemo(() => (query === null ? past.commits : eachChangeOnce(past.commits)), [past.commits, query]);
  const { opened: unfolded, merged, failed, toggle, readMore } = useMergedCommits(vaultPath);
  const rows = useMemo(() => landedRows(commits, unfolded, merged), [commits, unfolded, merged]);
  /** The cut that is drawn. Another one waits until its place is under what is drawn, or comes with a newer commit: no line moves for it. */
  const newest = past.commits[0]?.hash;
  const [cut, setCut] = useState({ fork, newest });
  if (cut.newest !== newest) setCut({ fork, newest });
  const cutAt = query === null ? (cut.fork?.hash ?? null) : null;
  const { items, itemOfRow } = useMemo(() => {
    const lines = commitItems(rows, new Date(), { cutAt, hasHead: query !== null });
    const places: number[] = [];
    for (const [place, line] of lines.entries()) if (line.kind === "row") places[line.index] = place;
    return { items: lines, itemOfRow: places };
  }, [rows, query, cutAt]);

  const [focused, setFocused] = useState<number | null>(null);
  const { listRef, height, drawn, first, isScrolled, rendered, showItem } = useListWindow(items, scrollRef, focused === null ? null : (itemOfRow[focused] ?? null), { ceiling: COMMIT_HEIGHT });
  const showRow = useCallback((index: number) => showItem(itemOfRow[index] ?? 0), [showItem, itemOfRow]);
  const { onKeyDown, onRowFocus, tabIndexOf } = useRovingRows({ count: rows.length, listRef, scrollToRow: showRow, rendered });
  const onFocus = useCallback(
    (index: number) => {
      setFocused(index);
      onRowFocus(index);
    },
    [onRowFocus],
  );

  const intent = useFocusIntent();
  useImperativeHandle(ref, () => ({
    focus: (hash) => {
      const index = rows.findIndex((row) => row.kind !== "rest" && row.commit.hash === hash);
      if (index === -1) return;
      showRow(index);
      intent.focus(() => listRef.current?.querySelector<HTMLElement>(`[data-row-index="${index}"]`), { preventScroll: true });
    },
  }), [rows, showRow, listRef, intent]);

  /** Goes to the commit, opening the merge that holds it and reading on until its row is there. */
  const goBack = (to: SearchReturn): boolean => {
    const indexOf = (hash: string | null) => rows.findIndex((row) => row.kind !== "rest" && row.commit.hash === hash);
    const own = indexOf(to.hash);
    const index = own === -1 ? indexOf(to.merge) : own;
    if (index === -1) scrollRef.current?.scrollTo({ top: to.scrollTop });
    else showItem(itemOfRow[index] ?? 0, to.align);
    const holder = rows[index];
    if (own === -1 && holder?.kind === "landed" && canOpen(holder.commit) && failed !== holder.commit.hash) {
      const { hash } = holder.commit;
      const brought = merged.get(hash);
      if (!holder.isOpen) {
        toggle(hash, true);
        return false;
      }
      if (!brought) return false;
      if (brought.more) {
        readMore(hash);
        return false;
      }
    }
    return true;
  };
  useReturn({ to: query === null ? returnTo : null, rows, failed, scrollRef, goBack, onReturned });

  const lastDrawn = drawn.findLast((line) => line.item.kind === "row")?.item;
  const lastDrawnRow = lastDrawn?.kind === "row" ? lastDrawn.index : -1;
  const rowOf = (hash: string | undefined) => (hash === undefined ? -1 : rows.findIndex((row) => row.kind === "landed" && row.commit.hash === hash));
  if (cut.fork?.hash !== fork?.hash && [cut.fork?.hash, fork?.hash].every((hash) => hash === undefined || rowOf(hash) === -1 || rowOf(hash) > lastDrawnRow)) setCut({ fork, newest });
  const cutRow = cutAt === null ? -1 : rowOf(cutAt);
  /** Until the place where the branch left the default one is read, all that is read is its own. */
  const ownRows = cutAt === null ? 0 : cutRow === -1 ? (past.more ? rows.length : 0) : cutRow;
  const strokes = useMemo((): Stroke[] => (whole === null ? ownLane(items, ownRows) : [{ kind: "line", ink: whole, isDotted: false, x: LANE_MIDDLE, from: 0, to: height }]), [items, ownRows, whole, height]);
  const isNearEnd = past.more && lastDrawn?.kind === "row" && lastDrawn.index >= rows.length - ROWS_AHEAD;
  useEffect(() => {
    if (isNearEnd) onNearEnd();
  }, [isNearEnd, onNearEnd]);

  /** Right opens a merge to what it brought; Left closes it, also from among them. */
  const onFold = (event: KeyboardEvent<HTMLElement>) => {
    const row = rows[Number((event.target as Element).closest<HTMLElement>("[data-row-index]")?.dataset.rowIndex ?? -1)];
    if (!row || (event.key !== "ArrowRight" && event.key !== "ArrowLeft")) return;
    if (row.kind === "landed") {
      const isWanted = event.key === "ArrowRight";
      if (canOpen(row.commit) && row.isOpen !== isWanted) toggle(row.commit.hash, isWanted);
    } else if (event.key === "ArrowLeft") {
      const merge = rows.findIndex((each) => each.kind === "landed" && each.commit.hash === row.merge);
      showRow(merge);
      intent.focus(() => listRef.current?.querySelector<HTMLElement>(`[data-row-index="${merge}"]`), { preventScroll: true });
      toggle(row.merge, false);
    }
  };

  const place = placeOfLine(items, rows, first);
  const foundCount = query === null ? null : t(more ? "history.foundMore" : "history.found", { count: commits.length });
  const ofMerge = (merge: GitPastCommit) => {
    const { title, pullRequest } = readSubject(merge);
    return pullRequest === null ? { text: title, beside: null } : { text: `#${pullRequest}`, beside: title };
  };
  const from = drawn[0]?.top ?? 0;
  const lastLine = drawn.at(-1);
  /** What stays would cover the start of a line that begins over the first row, so there it waits for a scroll. */
  const hasStaying = whole === null || isScrolled;
  const staying = "day" in place ? { text: place.day === null ? null : dayWords(place.day).text, beside: null } : ofMerge(place.merge);
  return (
    <ul
      ref={listRef}
      aria-label={t("history.title")}
      data-testid="git-commits"
      onKeyDown={(event) => {
        onKeyDown(event);
        onFold(event);
      }}
      onBlur={() => setFocused(null)}
      className="relative transition-none"
      style={{ height, "--git-lanes": `${LANE_STEP}px` } as CSSProperties}
    >
      {!hasStaying || (staying.text === null && foundCount === null) ? null : <StayingHeading height={COMMIT_HEIGHT} {...staying} count={foundCount} />}
      {drawn.map(({ item, key, top }) => {
        // The first in view is said by the heading that stays, which stands over it.
        if (item.kind === "day") return (hasStaying && item === items[first]) || item.isoTime === null ? null : <DayLine key={key} top={top} height={item.height} text={dayWords(item.isoTime).text} />;
        if (item.kind === "cut") return <CutLine key={key} top={top} height={item.height} text={t("history.sharedFromHere", { branch: cut.fork?.against ?? "" })} />;
        if (item.kind !== "row") return null;
        const { index, height } = item;
        const row = rows[index]!;
        const line = { index, top, height, tabIndex: tabIndexOf(index), onFocus };
        if (row.kind === "rest") {
          const hasFailed = failed === row.merge;
          return <RestRow key={key} {...line} count={row.count} hasFailed={hasFailed} isFirst={rows[index - 1]?.kind === "landed"} onPress={() => readMore(row.merge)} />;
        }
        const { commit } = row;
        return (
          <CommitRow
            key={key}
            {...line}
            commit={commit}
            isOffDay={item.isOffDay === true}
            otherAuthor={isOwn(commit.author) ? null : commit.author}
            upstream={row.kind === "landed" && upstream?.hash === commit.hash && index > 0 ? upstream.name : null}
            found={query}
            room={room}
            isOpen={commit.hash === opened}
            isOwn={row.kind === "landed" && index < ownRows}
            isUnfolded={row.kind === "landed" && row.isOpen}
            inset={row.kind === "merged" ? INSETS[Number(row.isFirst) + 2 * Number(row.isLast)]! : null}
            onOpen={onOpen}
            onToggle={toggle}
          />
        );
      })}
      <Lanes
        count={1}
        strokes={strokes}
        marks={drawn.flatMap(({ item, key, top }) => {
          const row = item.kind === "row" ? rows[item.index] : undefined;
          return row === undefined || row.kind === "rest" ? [] : [{ key, hash: row.commit.hash, middle: top + item.height / 2, x: LANE_MIDDLE, ink: whole ?? "trunk", isRing: false }];
        })}
        from={from}
        to={lastLine === undefined ? from : lastLine.top + lastLine.item.height}
      />
    </ul>
  );
}
