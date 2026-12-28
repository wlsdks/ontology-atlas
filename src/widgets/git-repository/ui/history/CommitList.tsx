import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useState, type KeyboardEvent, type Ref, type RefObject } from "react";
import { useFormatter, useTranslations } from "use-intl";

import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";

import { commitItems, DAY_HEIGHT, placeOfLine, type CommitsHeading } from "../../lib/list-items";
import { canOpen, eachChangeOnce, landedRows } from "../../lib/landed-rows";
import { readSubject } from "../../lib/read-subject";
import { dayApart } from "../../lib/day-apart";
import { useMergedCommits } from "../../model/use-merged-commits";
import type { PastCommits } from "../../model/use-past-commits";
import type { ListHandle } from "../files/use-file-rows";
import { CutLine, DayHeading, StayingHeading } from "../ListLine";
import { useListWindow } from "../use-list-window";
import { LandedCommitRow, MergedCommitRow, RestRow } from "./CommitRow";
import { Lane, laneOf } from "./Lane";

/** Fewer commits than this below the last drawn one ask for the next page. */
const ROWS_AHEAD = 40;

/** Where the history is shown again, once a search is over or by a step back to a commit. */
export interface SearchReturn {
  /** The commit opened from the search. */
  hash: string | null;
  /** The merge that brought it, which stands for it where it is not opened. */
  merge: string | null;
  /** Where the history stood before. */
  scrollTop: number;
  /** `auto` leaves a row where it is in view. */
  align: "center" | "auto";
}

/** The commits of one branch that are read, a heading for each day; over a search's answer the first says how many were found. */
export function CommitList({ ref, vaultPath, fork, upstream, past, ownName, opened, room, scrollRef, returnTo, onReturned, onOpen, onNearEnd }: {
  ref?: Ref<Pick<ListHandle, "focus">>;
  vaultPath: string;
  /** Where these commits left the default branch, by its name; `null` where there is no such place among them. */
  fork: { hash: string; defaultBranch: string } | null;
  /** Where the remote's branch stood at the last fetch. */
  upstream: { name: string; hash: string } | null;
  past: PastCommits;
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
  const format = useFormatter();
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
    const now = new Date();
    const headingOf = (isoTime: string): CommitsHeading => {
      const day = new Date(isoTime);
      const date = format.dateTime(day, { month: "long", day: "numeric", ...(day.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
      const apart = dayApart(day, now);
      if (apart === 0) return { text: t("history.today"), beside: date };
      if (apart === 1) return { text: t("history.yesterday"), beside: date };
      return { text: date, beside: format.dateTime(day, { weekday: "long" }) };
    };
    const lines = commitItems(rows, headingOf, cutAt);
    const places: number[] = [];
    for (const [place, line] of lines.entries()) if (line.kind === "row") places[line.index] = place;
    return { items: lines, itemOfRow: places };
  }, [rows, format, t, cutAt]);

  const [focused, setFocused] = useState<number | null>(null);
  const { listRef, height, drawn, first, rendered, showItem } = useListWindow(items, scrollRef, focused === null ? null : (itemOfRow[focused] ?? null), { ceiling: DAY_HEIGHT });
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
  const goBack = useEffectEvent((to: SearchReturn) => {
    const indexOf = (hash: string | null) => rows.findIndex((row) => row.kind !== "rest" && row.commit.hash === hash);
    const own = indexOf(to.hash);
    const index = own === -1 ? indexOf(to.merge) : own;
    if (index === -1) scrollRef.current?.scrollTo({ top: to.scrollTop });
    else showItem(itemOfRow[index] ?? 0, to.align);
    const holder = rows[index];
    if (own === -1 && holder?.kind === "landed" && canOpen(holder.commit) && failed !== holder.commit.hash) {
      const { hash } = holder.commit;
      const brought = merged.get(hash);
      if (!holder.isOpen) return toggle(hash, true);
      if (!brought) return;
      if (brought.more) return readMore(hash);
    }
    onReturned();
  });
  useLayoutEffect(() => {
    if (returnTo && query === null) goBack(returnTo);
  }, [returnTo, query, rows, failed]);
  const stopGoingBack = useEffectEvent(onReturned);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!returnTo || !scroller) return;
    const stop = () => stopGoingBack();
    const acts = ["wheel", "pointerdown", "keydown"] as const;
    for (const act of acts) scroller.addEventListener(act, stop, { passive: true });
    return () => {
      for (const act of acts) scroller.removeEventListener(act, stop);
    };
  }, [returnTo, scrollRef]);

  const lastDrawn = drawn.findLast((line) => line.item.kind === "row")?.item;
  const lastDrawnRow = lastDrawn?.kind === "row" ? lastDrawn.index : -1;
  const rowOf = (hash: string | undefined) => (hash === undefined ? -1 : rows.findIndex((row) => row.kind === "landed" && row.commit.hash === hash));
  if (cut.fork?.hash !== fork?.hash && [cut.fork?.hash, fork?.hash].every((hash) => hash === undefined || rowOf(hash) === -1 || rowOf(hash) > lastDrawnRow)) setCut({ fork, newest });
  const cutRow = cutAt === null ? -1 : rowOf(cutAt);
  /** Until the place where the branch left the default one is read, all that is read is its own. */
  const ownRows = cutAt === null ? 0 : cutRow === -1 ? (past.more ? rows.length : 0) : cutRow;
  const lane = useMemo(() => laneOf(items, ownRows), [items, ownRows]);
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

  // Over the first day the cut stands by itself.
  const place = items[first]?.kind === "cut" && first === 0 ? null : placeOfLine(items, rows, first);
  const foundCount = query === null ? null : t(more ? "history.foundMore" : "history.found", { count: commits.length });
  const headingOfMerge = (merge: GitPastCommit) => {
    const { title, pullRequest } = readSubject(merge);
    return pullRequest === null ? { text: title, beside: null } : { text: `#${pullRequest}`, beside: title };
  };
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
      style={{ height }}
    >
      {place === null ? null : <StayingHeading height={DAY_HEIGHT} {...("day" in place ? place.day : headingOfMerge(place.merge))} count={foundCount} />}
      {drawn.map(({ item, key, top }) => {
        // The first in view is said by the heading that stays, which stands over it.
        if (item.kind === "heading") return item === items[first] ? null : <DayHeading key={key} top={top} height={item.height} text={item.text} beside={item.beside ?? null} />;
        if (item.kind === "gap") return null;
        if (item.kind === "cut") return <CutLine key={key} top={top} height={item.height} text={t("history.sharedFromHere", { branch: cut.fork?.defaultBranch ?? "" })} />;
        const { index, height } = item;
        const row = rows[index]!;
        const line = { index, top, height, tabIndex: tabIndexOf(index), onFocus };
        if (row.kind === "rest") {
          const hasFailed = failed === row.merge;
          return <RestRow key={key} {...line} count={row.count} hasFailed={hasFailed} isFirst={rows[index - 1]?.kind === "landed"} onPress={() => readMore(row.merge)} />;
        }
        const { commit } = row;
        const shared = { ...line, room, found: query, isOpen: commit.hash === opened, onOpen };
        if (row.kind === "merged") return <MergedCommitRow key={key} {...shared} row={row} />;
        return (
          <LandedCommitRow
            key={key}
            {...shared}
            commit={commit}
            otherAuthor={isOwn(commit.author) ? null : commit.author}
            upstream={upstream?.hash === commit.hash && index > 0 ? upstream.name : null}
            isOwn={index < ownRows}
            isUnfolded={row.isOpen}
            onToggle={toggle}
          />
        );
      })}
      {lane === null ? null : (
        <Lane
          lane={lane}
          dots={drawn.flatMap(({ item, key, top }) => {
            const row = item.kind === "row" && item.index < ownRows ? rows[item.index] : undefined;
            return row?.kind === "landed" && !row.commit.merge ? [{ key, middle: top + item.height / 2, isOpen: row.commit.hash === opened }] : [];
          })}
        />
      )}
    </ul>
  );
}
