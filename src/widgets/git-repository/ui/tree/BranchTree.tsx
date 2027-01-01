import { useCallback, useEffect, useImperativeHandle, useMemo, useState, type CSSProperties, type KeyboardEvent, type Ref, type RefObject } from "react";
import { useTranslations } from "use-intl";

import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";

import { mostPressing, type AgentState } from "../../lib/agents-on-branches";
import { canOpen } from "../../lib/landed-rows";
import { COMMIT_HEIGHT } from "../../lib/list-items";
import { readSubject } from "../../lib/read-subject";
import { branchInks, isLive, liveBranches, type LaneInk } from "../../lib/tree/inks";
import { branchSpans } from "../../lib/tree/grounds";
import { newestInTree } from "../../lib/tree/checked-out";
import { inkOf, laneCount, laneFacts, LANE_STEP, livePlaceOf, livePlaceOfLine, markOf, treeStrokes, type LivePlace } from "../../lib/tree/lanes";
import { NAME_HEIGHT, treeItems, treeSections, type LineState, type TreeRead, type TreeRow, type TreeSection } from "../../lib/tree/rows";
import { branchTrees, closeLine, readOlderCommits, readOnLine, showWhole } from "../../model/tree/branch-tree";
import { sideMoving } from "../../model/tree/side-moving";
import { useMergedCommits } from "../../model/use-merged-commits";
import type { ListHandle } from "../files/use-file-rows";
import { DayLine } from "../ListLine";
import { useDayWords } from "../history/use-day-words";
import { useReturn, type SearchReturn } from "../history/use-return";
import { useListWindow } from "../use-list-window";
import { Lanes, type DrawnMark } from "./Lanes";
import { BranchGround, HeldLine, StayingBranch, TreeCommitRow, TreeHeading, TreeMoreRow, type AgentPlace, type HeadingAnswer, type HeadingWords, type TwigWords } from "./TreeRows";
import { useHeldPlace } from "./use-held-place";
import { useLandingMotion } from "./use-landing-motion";

/** Fewer rows than this below the last drawn one ask for the next page of the trunk. */
const ROWS_AHEAD = 40;
const STANDS_OVER = { ceiling: NAME_HEIGHT };
const HASH_LETTERS = 7;

const isToday = (isoTime: string): boolean => calendarDaysBetween(Date.parse(isoTime), Date.now()) === 0;
const hashOf = (row: TreeRow | undefined): string | null => (row === undefined || row.kind === "more" || row.kind === "live" ? null : row.commit.hash);

function agentAt(agents: ReadonlyMap<string, AgentState>, names: readonly (string | null | undefined)[], place: LivePlace | null, movingBeside: ReadonlySet<string>): AgentPlace | null {
  const state = mostPressing(names.flatMap((name) => agents.get(name ?? "") ?? []));
  return place === null || state === null ? null : { state, place, isStill: names.some((name) => movingBeside.has(name ?? "")) };
}

/** The branches of the repository beside two lines, the checked-out one's on top and the default branch's under it. */
export function BranchTree({ ref, vaultPath, read, agents, upstream, ownName, opened, room, scrollRef, returnTo, landing, said, onReturned, onOpen }: {
  ref?: Ref<Pick<ListHandle, "focus">>;
  vaultPath: string;
  read: TreeRead;
  /** The agents seen on each branch, by its name. */
  agents: ReadonlyMap<string, AgentState>;
  /** Where the remote's branch stood at the last fetch. */
  upstream: { name: string; hash: string } | null;
  /** The name this repository commits with. */
  ownName: string | null;
  opened: string | null;
  room: number;
  scrollRef: RefObject<HTMLElement | null>;
  returnTo: SearchReturn | null;
  /** The commit a merge just made, or moved to, and the branch that came in. */
  landing: { before: string; commit: string; isMerge: boolean; theirs: string } | null;
  /** What a merge came to, in the heading of the checked-out branch. */
  said: HeadingAnswer | null;
  onReturned: () => void;
  onOpen: (hash: string) => void;
}) {
  const t = useTranslations("atlasGit.tree");
  const says = useTranslations("atlasGit");
  const dayWords = useDayWords();
  const [{ branches: movingBeside }] = sideMoving.use(vaultPath);
  const { tree } = read;
  const { trunk, mine } = tree;
  const [{ states: asked, whole, hues }] = branchTrees.use(vaultPath);
  const { opened: merges, merged, failed, toggle: toggleMerge, readMore } = useMergedCommits(vaultPath);
  const isWaiting = [...asked.values()].includes("asked") || [...merges].some((hash) => !merged.has(hash));
  const isLate = useDelayedVisible(isWaiting);
  const states = useMemo(() => {
    const all = new Map<string, LineState>([...asked].filter(([, state]) => state === "refused" || isLate));
    if (isLate) for (const hash of merges) if (!merged.has(hash)) all.set(hash, "asked");
    if (failed !== null) all.set(failed, "refused");
    return all;
  }, [asked, isLate, merges, merged, failed]);

  const live = useMemo(() => liveBranches(read, agents), [read, agents]);
  const sections = useMemo(() => treeSections(read, { states, merges, merged, whole }, live), [read, states, merges, merged, whole, live]);
  const { items, rows } = useMemo(() => treeItems(sections), [sections]);
  const itemOfRow = useMemo(() => items.flatMap((item, place) => (item.kind === "row" ? [place] : [])), [items]);
  const facts = useMemo(() => laneFacts(read, branchInks(tree, hues, live), new Set([...agents].flatMap(([name, state]) => (isLive(state) ? [name] : [])))), [read, tree, hues, live, agents]);
  const strokes = useMemo(() => treeStrokes(items, rows, facts), [items, rows, facts]);
  const lanes = useMemo(() => laneCount(rows, facts), [rows, facts]);

  /** The row with the keyboard's focus, by its name: rows come and go over it. */
  const [focused, setFocused] = useState<{ key: string; index: number } | null>(null);
  const focusedAt = focused === null ? -1 : rows[focused.index]?.key === focused.key ? focused.index : rows.findIndex(({ key }) => key === focused.key);
  const { listRef, height, drawn, first, isScrolled, rendered, showItem } = useListWindow(items, scrollRef, focusedAt === -1 ? null : (itemOfRow[focusedAt] ?? null), STANDS_OVER);
  useHeldPlace(items, scrollRef, listRef, NAME_HEIGHT);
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

  /** The first stop of the keyboard is the row whose commit is open, else the newest one made here. */
  const enteredBy = opened ?? newestInTree(tree);
  const openedAt = useMemo(() => rows.findIndex((row) => hashOf(row) === enteredBy), [rows, enteredBy]);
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
    if (isWanted || row.kind === "live" || row.under === null) return;
    const holder = rows.findIndex(({ key }) => key === row.under);
    focusRow(holder);
    toggle(holder, false);
  };

  // Kept while nothing in it changes, or every row would be drawn again with each answer.
  const words = useMemo(() => {
    const said = new Map<string, TwigWords>();
    for (const row of rows) {
      if (row.kind !== "twig" && row.kind !== "live") continue;
      const names = row.kind === "twig" ? row.twig.names : [row.name];
      said.set(row.key, { names, commits: row.kind === "twig" ? row.twig.commits : null, ink: inkOf(row, facts), agent: agentAt(agents, names, livePlaceOf(row, facts), movingBeside) });
    }
    return said;
  }, [rows, facts, agents, movingBeside]);

  /** Over the commits of a line, or as what stays over the list once they are scrolled under it, from `firstRow` on. */
  const headingOf = (section: TreeSection, firstRow = 0): HeadingWords => {
    if (section.of === "nothing" || section.of === "unknown") return { name: t(section.of), ink: null, agent: null, beside: null };
    const isOneLine = section.of === "trunk" && facts.isTrunkMine;
    if (section.of === "mine" || (isOneLine && !section.isFurther && firstRow === 0)) {
      const name = section.of === "mine" ? mine?.checkedOut : trunk?.name;
      const at = section.of === "mine" ? "mine" : "trunk";
      return name
        ? { name, ink: "mine", agent: agentAt(agents, [name], livePlaceOfLine(at, name, facts), movingBeside), beside: t("current"), said }
        : { name: (mine?.hash ?? "").slice(0, HASH_LETTERS), ink: "mine", agent: null, beside: t("currentCommit") };
    }
    // The local branch can stand on an older commit than the line shows: the line is then origin's alone.
    const isHere = trunk === null || trunk.name === null || trunk.names.includes(trunk.name);
    const name = (isHere ? null : trunk.against) ?? trunk?.name ?? (trunk?.hash ?? "").slice(0, HASH_LETTERS);
    // Its name stands again over older commits, where nobody works.
    const agent = isHere && firstRow === 0 && !section.isFurther ? agentAt(agents, [trunk?.name], livePlaceOfLine("trunk", trunk?.name, facts), movingBeside) : null;
    return { name, ink: isOneLine ? "mine" : "trunk", agent, beside: isOneLine && !section.isFurther ? t("current") : null };
  };
  /** Over the checked-out branch's commits, where the first is of today: no line names that day. */
  const beginsToday = (section: TreeSection): boolean => {
    const newest = section.rows.find((row) => row.kind === "commit");
    return !section.isFurther && (section.of === "mine" || (section.of === "trunk" && facts.isTrunkMine)) && newest?.kind === "commit" && isToday(newest.commit.isoTime);
  };
  /** What the first line in view is of; nothing where it is the list's first row, which says so itself. */
  const headingInView = (): HeadingWords | null => {
    const line = items[first];
    if (line === undefined || (first === 0 && line.kind === "row")) return null;
    const row = line.kind === "row" ? rows[line.index] : undefined;
    const under = row?.kind === "inner" || row?.kind === "more" ? row.under : null;
    const holder = under === null ? row : rows.find(({ key }) => key === under);
    if (holder?.kind === "twig" || holder?.kind === "live") return { name: holder.name, ink: inkOf(holder, facts), agent: words.get(holder.key)?.agent ?? null, beside: null };
    if (holder !== undefined && holder !== row && holder.kind === "commit") return { name: readSubject(holder.commit).title, ink: null, agent: null, beside: null };
    // The room over a heading still belongs to what is above it.
    const at = row === undefined ? items.findLast((item, place) => place <= first && item.kind === "section") : null;
    const section = row === undefined ? (at?.kind === "section" ? sections[at.at] : undefined) : sections.find((each) => each.rows.includes(row));
    if (section === undefined) return null;
    const own = section.rows.findIndex((each) => each.kind === "commit");
    const place = row === undefined ? 0 : section.rows.indexOf(row);
    const heading = headingOf(section, place <= own ? 0 : place);
    const over = line.kind === "section" ? null : items.findLast((item, at) => at <= first && (item.kind === "day" || item.kind === "section"));
    return over?.kind === "day" && over.isoTime !== null ? { ...heading, beside: dayWords(over.isoTime).text } : heading;
  };
  const staying = isScrolled ? headingInView() : null;

  const cameIn: LaneInk = hues.get(landing?.theirs ?? "") ?? "trunk";
  const landedAt = landing === null ? -1 : rows.findIndex((row) => row.kind === "commit" && row.commit.hash === landing.commit);
  const landedKey = rows[landedAt]?.key ?? null;
  const landed = useMemo(() => (landedKey === null ? null : { key: landedKey, isMerge: landing?.isMerge === true, ink: cameIn }), [landedKey, landing?.isMerge, cameIn]);
  const lines = drawn.map((line) => ({ ...line, height: line.item.height, isOffDay: line.item.kind === "row" && line.item.isOffDay, row: line.item.kind === "row" ? rows[line.item.index] : undefined }));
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
      style={{ height, "--git-lanes": `${lanes * LANE_STEP}px` } as CSSProperties}
    >
      {branchSpans(drawn, rows, sections, facts).map(({ key, ...span }) => <BranchGround key={`ground ${key}`} {...span} />)}
      {staying === null ? null : <StayingBranch height={NAME_HEIGHT} {...staying} />}
      {drawn.map(({ item, key, top }) => {
        // The first in view is said by the heading that stays, which stands over it.
        if (item.kind === "section") return isScrolled && item === items[first] ? null : <TreeHeading key={key} line={String(key)} top={top} height={item.height} time={beginsToday(sections[item.at]!) ? says("history.today") : null} {...headingOf(sections[item.at]!)} />;
        if (item.kind === "day") return item.isoTime === null ? null : <DayLine key={key} top={top} height={item.height} text={dayWords(item.isoTime).text} />;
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
            isOpen={hashOf(row) === opened}
            twig={words.get(row.key) ?? null}
            mark={markOf(row, facts)?.x ?? 0}
            isOffDay={item.isOffDay === true}
            upstream={row.kind !== "inner" && upstream?.hash === commit.hash && commit.hash !== mine?.hash ? upstream.name : null}
            otherAuthor={isOwn(commit.author) ? null : commit.author}
            found={null}
            openable={openableOf(row)}
            isUnfolded={(row.kind === "commit" || row.kind === "twig") && row.isOpen}
            onOpen={onOpen}
            onToggle={toggle}
          />
        );
      })}
      {leaving.map(({ key, top, height: high, row, isOffDay }) =>
        // Only the row of the branch that came in is gone; the others were pushed out of sight.
        row?.kind !== "twig" ? null : (
          <TreeCommitRow key={`leaving ${key}`} isLeaving name="" index={-1} top={top} height={high} tabIndex={-1} onFocus={onFocus} kind="twig" commit={row.commit} room={room} isOpen={false} twig={{ names: row.twig.names, commits: row.twig.commits, ink: inkOf(row, facts), agent: null }} mark={markOf(row, facts)?.x ?? 0} isOffDay={isOffDay === true} otherAuthor={null} upstream={null} found={null} openable={null} isUnfolded={false} onOpen={onOpen} onToggle={toggle} />
        ),
      )}
      <Lanes
        count={lanes}
        hook={hook}
        onHookGone={onHookGone}
        strokes={strokes}
        marks={drawn.flatMap(({ item, key, top }): DrawnMark[] => {
          const row = item.kind === "row" ? rows[item.index] : undefined;
          const mark = row === undefined ? null : markOf(row, facts);
          return row === undefined || row.kind === "more" || mark === null ? [] : [{ ...mark, key, hash: row.commit.hash, middle: top + item.height - COMMIT_HEIGHT / 2 }];
        })}
        from={from}
        to={lastLine === undefined ? from : lastLine.top + lastLine.item.height}
      />
    </ul>
  );
}
