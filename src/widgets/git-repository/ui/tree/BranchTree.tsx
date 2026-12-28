import { useCallback, useEffect, useImperativeHandle, useMemo, useState, type KeyboardEvent, type Ref, type RefObject } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { GIT_LIST_GROUND } from "@/shared/ui/tokens/git-frame";

import { besideTitle } from "../../lib/beside-title";
import { canOpen } from "../../lib/landed-rows";
import { DAY_HEIGHT } from "../../lib/list-items";
import { readSubject } from "../../lib/read-subject";
import { laneFacts, markOf, treeStrokes } from "../../lib/tree/lanes";
import { treeItems, treeSections, type LineState, type TreeRead, type TreeRow, type TreeSection } from "../../lib/tree/rows";
import { branchTrees, closeLine, readOlderCommits, readOnLine, showWhole } from "../../model/tree/branch-tree";
import { useMergedCommits } from "../../model/use-merged-commits";
import type { ListHandle } from "../files/use-file-rows";
import { useDayWords } from "../history/use-day-words";
import { useReturn, type SearchReturn } from "../history/use-return";
import { STEPS_BACK } from "../ListLine";
import { useListWindow } from "../use-list-window";
import { Lanes } from "./Lanes";
import { HeadingLine, HeldLine, STAYING_HEADING, TreeCommitRow, TreeHeading, TreeMoreRow, type HeadingAnswer, type HeadingWords } from "./TreeRows";
import { useHeldPlace } from "./use-held-place";
import { useLandingMotion } from "./use-landing-motion";

/** Fewer rows than this below the last drawn one ask for the next page of the trunk. */
const ROWS_AHEAD = 40;
const STANDS_OVER = { ceiling: DAY_HEIGHT };
const HASH_LETTERS = 7;

const hashOf = (row: TreeRow | undefined): string | null => (row === undefined || row.kind === "more" ? null : row.commit.hash);

/** The branches of the repository beside two lines, the checked-out one's on top and the default branch's under it. */
export function BranchTree({ ref, vaultPath, read, upstream, ownName, opened, room, scrollRef, returnTo, landing, said, onReturned, onOpen }: {
  ref?: Ref<Pick<ListHandle, "focus">>;
  vaultPath: string;
  read: TreeRead;
  /** Where the remote's branch stood at the last fetch. */
  upstream: { name: string; hash: string } | null;
  /** The name this repository commits with. */
  ownName: string | null;
  opened: string | null;
  room: number;
  scrollRef: RefObject<HTMLElement | null>;
  returnTo: SearchReturn | null;
  /** The commit a merge just made, or moved to. */
  landing: { before: string; commit: string; isMerge: boolean } | null;
  /** What a merge came to, in the heading of the checked-out branch. */
  said: HeadingAnswer | null;
  onReturned: () => void;
  onOpen: (hash: string) => void;
}) {
  const t = useTranslations("atlasGit.tree");
  const says = useTranslations("atlasGit");
  const dayWords = useDayWords();
  const { tree } = read;
  const { trunk, mine } = tree;
  const [{ states: asked, whole }] = branchTrees.use(vaultPath);
  const { opened: merges, merged, failed, toggle: toggleMerge, readMore } = useMergedCommits(vaultPath);
  const isWaiting = [...asked.values()].includes("asked") || [...merges].some((hash) => !merged.has(hash));
  const isLate = useDelayedVisible(isWaiting);
  const states = useMemo(() => {
    const all = new Map<string, LineState>([...asked].filter(([, state]) => state === "refused" || isLate));
    if (isLate) for (const hash of merges) if (!merged.has(hash)) all.set(hash, "asked");
    if (failed !== null) all.set(failed, "refused");
    return all;
  }, [asked, isLate, merges, merged, failed]);

  const sections = useMemo(() => treeSections(read, { states, merges, merged, whole }), [read, states, merges, merged, whole]);
  const { items, rows } = useMemo(() => treeItems(sections), [sections]);
  const itemOfRow = useMemo(() => items.flatMap((item, place) => (item.kind === "row" ? [place] : [])), [items]);
  const facts = useMemo(() => laneFacts(read), [read]);
  const strokes = useMemo(() => treeStrokes(items, rows, facts), [items, rows, facts]);

  /** The row with the keyboard's focus, by its name: rows come and go over it. */
  const [focused, setFocused] = useState<{ key: string; index: number } | null>(null);
  const focusedAt = focused === null ? -1 : rows[focused.index]?.key === focused.key ? focused.index : rows.findIndex(({ key }) => key === focused.key);
  const { listRef, height, drawn, first, rendered, showItem } = useListWindow(items, scrollRef, focusedAt === -1 ? null : (itemOfRow[focusedAt] ?? null), STANDS_OVER);
  useHeldPlace(items, scrollRef, listRef, DAY_HEIGHT);
  const showRow = useCallback((index: number) => showItem(itemOfRow[index] ?? 0), [showItem, itemOfRow]);
  const { onKeyDown, onRowFocus, tabIndexOf } = useRovingRows({ count: rows.length, listRef, scrollToRow: showRow, rendered });
  const onFocus = useCallback(
    (index: number) => {
      const key = rows[index]?.key;
      if (key !== undefined) setFocused({ key, index });
      onRowFocus(index);
    },
    [rows, onRowFocus],
  );
  const intent = useFocusIntent();
  const focusRow = useCallback(
    (index: number) => {
      showRow(index);
      intent.focus(() => listRef.current?.querySelector<HTMLElement>(`[data-row-index="${index}"]`), { preventScroll: true });
    },
    [showRow, intent, listRef],
  );
  // The row that was pressed gave way to what it brought, or stands elsewhere now.
  if (focused !== null && focusedAt !== focused.index) {
    const index = focusedAt === -1 ? Math.min(focused.index, rows.length - 1) : focusedAt;
    const key = rows[index]?.key;
    setFocused(key === undefined ? null : { key, index });
  }
  useEffect(() => {
    if (focused === null) return;
    onRowFocus(focused.index);
    if (document.activeElement === document.body) focusRow(focused.index);
  }, [focused, onRowFocus, focusRow]);

  /** The first stop of the keyboard is the row whose commit is open, wherever it stands. */
  const openedAt = useMemo(() => rows.findIndex((row) => hashOf(row) === opened), [rows, opened]);
  const isEntered = focused !== null;
  useEffect(() => {
    if (!isEntered && openedAt !== -1) onRowFocus(openedAt);
  }, [isEntered, openedAt, onRowFocus]);

  useImperativeHandle(ref, () => ({
    focus: (hash) => {
      const index = rows.findIndex((row) => hashOf(row) === hash);
      if (index !== -1) focusRow(index);
    },
  }), [rows, focusRow]);

  /** Goes to the commit, opening the merge that brought it and reading on until its row is there. */
  const goBack = (to: SearchReturn): boolean => {
    const indexOf = (hash: string | null) => (hash === null ? -1 : rows.findIndex((row) => hashOf(row) === hash));
    const own = indexOf(to.hash);
    const index = own === -1 ? indexOf(to.merge) : own;
    if (index === -1) {
      scrollRef.current?.scrollTo({ top: to.scrollTop });
      return true;
    }
    showItem(itemOfRow[index] ?? 0, to.align);
    const holder = rows[index]!;
    if (own !== -1 || holder.kind !== "commit" || !canOpen(holder.commit) || failed === holder.commit.hash) return true;
    const { hash } = holder.commit;
    const brought = merged.get(hash);
    if (!holder.isOpen) toggleMerge(hash, true);
    else if (!brought) return false;
    else if (!whole.has(hash)) showWhole(vaultPath, hash);
    else if (brought.more) readMore(hash);
    else return true;
    return false;
  };
  useReturn({ to: returnTo, rows, failed, scrollRef, goBack, onReturned });

  const lastDrawn = drawn.findLast((line) => line.item.kind === "row")?.item;
  const isNearEnd = read.hasOlder && lastDrawn?.kind === "row" && lastDrawn.index >= rows.length - ROWS_AHEAD;
  useEffect(() => {
    if (isNearEnd) void readOlderCommits(vaultPath);
  }, [isNearEnd, vaultPath, read.older.length]);

  const openableOf = (row: TreeRow): string | null => {
    if (row.kind === "commit") return canOpen(row.commit) ? says("history.brought", { count: row.commit.brought ?? 0 }) : null;
    if (row.kind !== "twig" || row.twig.rows <= 1) return null;
    return row.twig.commits === null ? t("commitsHere") : says("history.brought", { count: row.twig.commits });
  };
  const toggle = useCallback(
    (index: number, isOpen: boolean) => {
      const row = rows[index];
      if (row?.kind === "commit") toggleMerge(row.commit.hash, isOpen);
      else if (row?.kind === "twig" && isOpen) void readOnLine(vaultPath, row.name);
      else if (row?.kind === "twig") closeLine(vaultPath, row.name);
    },
    [rows, toggleMerge, vaultPath],
  );
  const onMore = (row: Extract<TreeRow, { kind: "more" }>) => {
    const { more } = row;
    if (more.of === "branches") showWhole(vaultPath, more.place);
    else if (more.of === "line") void readOnLine(vaultPath, more.name);
    else if (!whole.has(more.hash) && merged.has(more.hash)) showWhole(vaultPath, more.hash);
    else readMore(more.hash);
  };
  /** Right opens what stands under a row; Left closes it, also from among it. */
  const onFold = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = Number((event.target as Element).closest<HTMLElement>("[data-row-index]")?.dataset.rowIndex ?? focusedAt);
    const row = rows[index];
    if (!row) return;
    const isWanted = event.key === "ArrowRight";
    if (row.kind === "commit" || row.kind === "twig") {
      if (openableOf(row) !== null && row.isOpen !== isWanted) toggle(index, isWanted);
      return;
    }
    if (isWanted || row.under === null) return;
    const holder = rows.findIndex(({ key }) => key === row.under);
    focusRow(holder);
    toggle(holder, false);
  };

  const headingOf = (section: TreeSection, firstRow = 0): HeadingWords => {
    if (section.of === "nothing" || section.of === "unknown") return { name: t(section.of), beside: null };
    const isOneLine = section.of === "trunk" && facts.isTrunkMine;
    if (section.of === "mine" || (isOneLine && !section.isFurther && firstRow === 0)) {
      const name = section.of === "mine" ? mine?.checkedOut : trunk?.name;
      return name ? { name, beside: t("current"), said } : { name: (mine?.hash ?? "").slice(0, HASH_LETTERS), beside: t("currentCommit") };
    }
    const day = section.rows.slice(firstRow).find((row) => row.kind === "commit") ?? section.rows.findLast((row) => row.kind === "commit");
    const isMineBehind = trunk?.name === mine?.checkedOut && !facts.isTrunkMine;
    const name = (isMineBehind ? trunk?.against : null) ?? trunk?.name ?? (trunk?.hash ?? "").slice(0, HASH_LETTERS);
    return { name, beside: day?.kind === "commit" ? dayWords(day.commit.isoTime).text : null };
  };
  /** What the first line in view is of. */
  const headingInView = (): HeadingWords | null => {
    // The room over a heading still belongs to what is above it.
    const line = items[first];
    const heading = items.findLast((item, at) => at <= first && item.kind === "section");
    if (heading?.kind !== "section") return null;
    const section = sections[heading.at]!;
    const row = line?.kind === "row" ? rows[line.index] : undefined;
    if (row?.kind === "inner" || (row?.kind === "more" && row.under !== null)) {
      const holder = rows.find(({ key }) => key === row.under);
      if (holder?.kind === "twig") return { name: holder.name, beside: null };
      if (holder?.kind === "commit") return { name: readSubject(holder.commit).title, beside: null };
    }
    return headingOf(section, row === undefined ? 0 : section.rows.indexOf(row));
  };
  const staying = headingInView();

  const landedAt = landing === null ? -1 : rows.findIndex((row) => row.kind === "commit" && row.commit.hash === landing.commit);
  const landedKey = rows[landedAt]?.key ?? null;
  const landed = useMemo(() => (landedKey === null ? null : { key: landedKey, isMerge: landing?.isMerge === true }), [landedKey, landing?.isMerge]);
  const lines = drawn.map((line) => ({ ...line, height: line.item.height, row: line.item.kind === "row" ? rows[line.item.index] : undefined }));
  const { leaving, hook, onHookGone } = useLandingMotion(listRef, lines, landed);

  const moreWords = (row: Extract<TreeRow, { kind: "more" }>): string => {
    if (row.state === "refused") return says("history.broughtFailed");
    if (row.state === "asked") return says("historyMoreBusy");
    if (row.more.of === "branches") return t("moreBranches", { count: row.count ?? 0 });
    return row.count === null ? t("moreUncounted") : t("moreCommits", { count: row.count });
  };
  // GitHub may write the same name in other capitals on the merges it makes.
  const isOwn = (author: string) => author.toLowerCase() === ownName?.toLowerCase();

  const from = drawn[0]?.top ?? 0;
  const lastLine = drawn.at(-1);
  return (
    <ul
      ref={listRef}
      aria-label={says("history.title")}
      data-testid="git-tree"
      onKeyDown={(event) => {
        onKeyDown(event);
        onFold(event);
      }}
      onBlur={() => setFocused(null)}
      className="relative transition-none"
      style={{ height }}
    >
      {staying === null ? null : (
        <li data-testid="git-history-place" style={{ height: DAY_HEIGHT }} className={cn("sticky top-0 z-1 mr-px -ml-3.5 pr-5", GIT_LIST_GROUND, STAYING_HEADING)}>
          <span className={cn("flex min-w-0 flex-1 items-end gap-2", STEPS_BACK)}><HeadingLine {...staying} /></span>
        </li>
      )}
      {drawn.map(({ item, key, top }) => {
        // The first in view is said by the heading that stays, which stands over it.
        if (item.kind === "section") return item === items[first] ? null : <TreeHeading key={key} top={top} height={item.height} {...headingOf(sections[item.at]!)} />;
        if (item.kind === "held") return <HeldLine key={key} top={top} height={item.height} text={says("place.notHeld", { count: 0, branch: trunk?.against ?? trunk?.name ?? "" })} />;
        if (item.kind !== "row") return null;
        const { index } = item;
        const row = rows[index]!;
        const line = { name: String(key), index, top, height: item.height, tabIndex: tabIndexOf(index), onFocus };
        if (row.kind === "more") return <TreeMoreRow key={key} {...line} words={moreWords(row)} onPress={() => onMore(row)} />;
        const { commit } = row;
        return (
          <TreeCommitRow
            key={key}
            {...line}
            kind={row.kind}
            commit={commit}
            room={room}
            isOpen={commit.hash === opened}
            twig={row.kind === "twig" ? row.twig : null}
            beside={row.kind === "commit" ? besideTitle(commit, { upstream: upstream?.hash === commit.hash && commit.hash !== mine?.hash ? upstream.name : null, otherAuthor: isOwn(commit.author) ? null : commit.author, found: null }) : null}
            openable={openableOf(row)}
            isUnfolded={row.kind !== "inner" && row.isOpen}
            onOpen={onOpen}
            onToggle={toggle}
          />
        );
      })}
      {leaving.map(({ key, top, height: high, row }) =>
        // Only the row of the branch that came in is gone; the others were pushed out of sight.
        row?.kind !== "twig" ? null : (
          <TreeCommitRow key={`leaving ${key}`} isLeaving name="" index={-1} top={top} height={high} tabIndex={-1} onFocus={onFocus} kind="twig" commit={row.commit} room={room} isOpen={false} twig={row.twig} beside={null} openable={null} isUnfolded={false} onOpen={onOpen} onToggle={toggle} />
        ),
      )}
      <Lanes
        hook={hook}
        onHookGone={onHookGone}
        strokes={strokes}
        marks={drawn.flatMap(({ item, key, top }) => {
          const mark = item.kind === "row" ? markOf(rows[item.index]!, facts) : null;
          return mark === null ? [] : [{ ...mark, key, middle: top + item.height / 2 }];
        })}
        from={from}
        to={lastLine === undefined ? from : lastLine.top + lastLine.item.height}
      />
    </ul>
  );
}
