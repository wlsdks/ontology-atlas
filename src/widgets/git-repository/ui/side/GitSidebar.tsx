import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Search } from "lucide-react";
import { useFormatter, useTranslations } from "use-intl";

import type { ListedRefs, PastDefault } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { Input } from "@/shared/ui/fields/input";
import { TooltipProvider } from "@/shared/ui/hints/tooltip";
import { GIT_COLUMN_LINE, GIT_EDGE, GIT_PAGE_GROUND } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { AgentState } from "../../lib/agents-on-branches";
import { branchesByNeed } from "../../lib/branches-by-need";
import { placeId, type GitPlace } from "../../lib/git-place";
import { foldsOver, namesIn, NAMES_AT_A_LOOK, PLACE_HEIGHT, rowOver, SIDE_ROW_HEIGHT, sideItems, sideParts, sideRows, type SideRow } from "../../lib/side-rows";
import { branchInks, liveBranches, type LaneInk } from "../../lib/tree/inks";
import type { DroppedStash, LeftCommit } from "../../model/branch-acts";
import { branchTrees } from "../../model/tree/branch-tree";
import { useCommitAge } from "../../model/use-commit-age";
import { INK, OUTER_INSET, SIDE_INSET, WELL } from "./side-class";
import { SideBand, type BranchPicker } from "./SideBand";
import { BranchFacts, SideHeading, SideLine } from "./SideLine";
import { SideList, type DrawnLine, type SideReach } from "./SideList";
import { useFootMotion } from "./use-foot-motion";
import { useHeldWhileAimed } from "./use-held-while-aimed";
import type { SideFold } from "./use-side-fold";

const NO_FOLDS: ReadonlyMap<string, boolean> = new Map();
const NO_INKS: ReadonlyMap<string, LaneInk> = new Map();
/** The room over and under the foot's lines. */
const FOOT_ROOM = 18;
/** The well keeps this much of its lines however much of the foot is unfolded. */
const LEAST_WELL = 144;
const WELL_ROOM = 22;
const FIELD_HEIGHT = 32;

const isFolding = (row: SideRow) => row.kind === "section" || row.kind === "folder" || row.kind === "fold";

/** What the branches' order is made of. */
interface Known {
  refs: ListedRefs | null;
  past: PastDefault | null | undefined;
  agents: ReadonlyMap<string, AgentState>;
}
const standsOn = ({ refs }: Known) => (refs?.head.kind === "branch" ? refs.head.name : refs?.head.hash);
const isSameStand = (kept: Known, latest: Known) => kept.refs !== null && standsOn(kept) === standsOn(latest);

/**
 * The repository from top to bottom: where the person stands, the places of the page, the branches by what
 * needs the person, and the names looked for less often. One press opens a name in the list beside, and
 * changes nothing on disk.
 */
export function GitSidebar({ ref, vaultPath, status, refs: latestRefs, past: latestPast, agents: latestAgents, dropped, left, changes, reading, place, fold, picker, onOpen }: {
  ref: Ref<HTMLElement>;
  vaultPath: string;
  status: Pick<GitStatusResult, "branch" | "detached" | "headShortHash" | "upstream">;
  /** `null` until they are read. */
  refs: ListedRefs | null;
  /** Commits that the default branch does not hold, by branch. They come after the names. */
  past: PastDefault | null | undefined;
  /** The agents seen on each branch, by its name. */
  agents: ReadonlyMap<string, AgentState>;
  /** Deleted stashes that can still be put back. */
  dropped: readonly DroppedStash[];
  /** Commits a switch left behind on no branch. */
  left: readonly LeftCommit[];
  /** Uncommitted files; `null` before they are counted. */
  changes: number | null;
  /** What the open folder's documents are called here; `null` without any. */
  reading: "ontology" | "documents" | null;
  place: GitPlace;
  fold: SideFold;
  /** The band opens the list of branches with it; `null` while the title bar does. */
  picker: BranchPicker | null;
  onOpen: (place: GitPlace) => void;
}) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const ageOf = useCommitAge();
  const [folds, setFolds] = useArrivalMemory<ReadonlyMap<string, boolean>>(`${vaultPath}:git-folds`, NO_FOLDS);
  const [typed, setTyped] = useState("");

  const latest = useMemo<Known>(() => ({ refs: latestRefs, past: latestPast, agents: latestAgents }), [latestRefs, latestPast, latestAgents]);
  const [{ refs, past, agents }, aim] = useHeldWhileAimed(latest, isSameStand);
  const need = useMemo(() => (refs === null ? null : branchesByNeed(refs, past, agents)), [refs, past, agents]);

  const [{ read, hues }] = branchTrees.use(vaultPath);
  const inks = useMemo(() => (read === null ? NO_INKS : branchInks(read.tree, hues, liveBranches(read, agents))), [read, hues, agents]);

  const openId = placeId(place);
  const checkedOut = latestRefs?.head.kind === "branch" ? latestRefs.head.name : null;
  const isHereOpen = place.kind === "branch" && place.name === checkedOut;
  /** What the open entry is folded into opens with it, and stays so when another one is opened. */
  const [unfolded, setUnfolded] = useState<string | null>(null);
  if (refs !== null && need !== null) {
    const over = foldsOver(refs, need, place);
    const shows = [openId, ...over].join("\n");
    if (unfolded !== shows) {
      setUnfolded(shows);
      const closed = over.filter((key) => folds.get(key) !== true);
      if (closed.length > 0) setFolds(new Map([...folds, ...closed.map((key) => [key, true] as const)]));
    }
  }

  const isLooking = typed.trim() !== "";
  const rows = useMemo(() => sideRows({ refs, need, past, folds, typed, changes, hasOntology: reading !== null, dropped: dropped.map(({ stash }) => stash), left }), [refs, need, past, folds, typed, changes, reading, dropped, left]);
  const against = past?.against ?? null;
  const { places, wellItems, foot, listOfRow } = useMemo(() => {
    const parts = sideParts(rows);
    const words = (count: number) => ({ text: t("side.notInYet", { branch: against ?? "" }), beside: format.number(count) });
    const sections = parts.foot.map(({ head, body }) => ({ head, key: rows[head]!.key, items: sideItems(rows, body, words), body }));
    const lists = new Map<number, string>();
    for (const index of parts.branches) lists.set(index, "branches");
    for (const { key, body } of sections) for (const index of body) lists.set(index, key);
    return { places: parts.places, wellItems: sideItems(rows, parts.branches, words), foot: sections, listOfRow: lists };
  }, [rows, against, t, format]);

  /** How often a person folded or unfolded something. */
  const [folded, setPressed] = useState(0);
  const footRef = useRef<HTMLDivElement | null>(null);
  const keepFootPlaces = useFootMotion(footRef);

  // The arrows walk every list as one, by the rows' places among all of them.
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const shows = useRef(new Map<string, (row: number) => void>());
  const register = useCallback<SideReach["register"]>((list, show) => {
    if (show === null) shows.current.delete(list);
    else shows.current.set(list, show);
  }, []);
  const showRow = useCallback((index: number) => shows.current.get(listOfRow.get(index) ?? "")?.(index), [listOfRow]);
  const { focusIndex, onKeyDown, onRowFocus } = useRovingRows({ count: rows.length, listRef: bodyRef, scrollToRow: showRow });
  const [stopKey, setStopKey] = useState<string | null>(null);
  const [hasFocus, setHasFocus] = useState(false);
  const onFocus = useCallback(
    (index: number) => {
      setStopKey(rows[index]?.key ?? null);
      setHasFocus(true);
      onRowFocus(index);
    },
    [rows, onRowFocus],
  );
  // The branches take another order by themselves, and the stop goes with its row.
  const stopAt = useMemo(() => rows.findIndex((row) => row.key === stopKey), [rows, stopKey]);
  useLayoutEffect(() => {
    if (stopAt !== -1) onRowFocus(stopAt);
  }, [stopAt, onRowFocus]);
  const reach: SideReach = { stop: focusIndex, hasFocus, register };

  const intent = useFocusIntent();
  const focusRow = (index: number) => {
    showRow(index);
    intent.focus(() => bodyRef.current?.querySelector<HTMLElement>(`[data-row-index="${index}"]`), { preventScroll: true });
  };
  // What was opened from elsewhere, such as the tree, comes into view here too.
  const openAt = useMemo(() => rows.findIndex((row) => row.key === openId), [rows, openId]);
  const shownId = useRef(openId);
  useLayoutEffect(() => {
    if (shownId.current === openId || openAt === -1) return;
    shownId.current = openId;
    showRow(openAt);
  }, [openId, openAt, showRow]);

  const press = (row: SideRow) => {
    if (row.kind === "section" || row.kind === "folder" || row.kind === "fold") {
      keepFootPlaces();
      setFolds(new Map(folds).set(row.key, isLooking || !row.isOpen));
      setTyped("");
      setPressed((times) => times + 1);
    } else if (row.kind === "place" || row.kind === "name") {
      onOpen(row.place);
      fold.close();
    }
  };
  /** Right unfolds, or goes in; Left folds, or goes to what the row stands under. */
  const onFold = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = Number((event.target as Element).closest<HTMLElement>("[data-row-index]")?.dataset.rowIndex ?? -1);
    const row = rows[index];
    if (!row) return;
    event.preventDefault();
    const isOpen = "isOpen" in row && row.isOpen;
    if (event.key === "ArrowRight") {
      if (isOpen) focusRow(Math.min(index + 1, rows.length - 1));
      else if (isFolding(row)) press(row);
    } else if (isOpen) press(row);
    else focusRow(rowOver(rows, index));
  };
  /** Enter in the field opens what stands first, and never switches to it. */
  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    const first = rows.findIndex((row) => row.kind === "name");
    if (event.key === "Escape" && typed !== "") {
      event.stopPropagation();
      setTyped("");
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      focusRow(places.length);
    } else if (event.key === "Enter" && isLooking && first !== -1) {
      event.preventDefault();
      press(rows[first]!);
    }
  };

  const lineOf = (index: number, line: DrawnLine, tabIndex: number, isLeaving = false) => {
    const row = rows[index];
    if (!row) return null;
    // The checked-out branch has no row, and History holds its commits.
    const isOpen = row.key === openId || (isHereOpen && row.key === "history" && !isLooking);
    return (
      <SideLine key={isLeaving ? `leaving ${line.key}` : line.key} line={line} isLeaving={isLeaving} row={row} index={isLeaving ? -1 : index} isOpen={!isLeaving && isOpen} isFlat={isLooking} reading={reading} against={against} ageOf={ageOf} inks={inks} tabIndex={tabIndex} onFocus={onFocus} onPress={() => press(row)} />
    );
  };
  const drawLine = (line: DrawnLine, tabIndex: number, isLeaving: boolean) =>
    line.item.kind === "row" ? lineOf(line.item.index, line, tabIndex, isLeaving) : <SideHeading key={isLeaving ? `leaving ${line.key}` : line.key} line={line} isLeaving={isLeaving} />;
  /** A line of a list that is always whole. */
  const stillLine = (index: number, top: number, height: number) => lineOf(index, { item: { kind: "row", key: rows[index]!.key, height, index }, key: rows[index]!.key, top, height }, index === focusIndex ? 0 : -1);

  const here = latestRefs?.branches.find((branch) => branch.isCurrent) ?? null;
  const upstream = here?.upstream?.kind === "held" ? here.upstream : null;
  // The default branch has no count of its own: what it holds over the one all are measured against is its distance from it.
  const hereCommits = here === null ? null : (latestPast?.commits?.[here.name] ?? (upstream !== null && upstream.name === latestPast?.against ? (upstream.apart?.ahead ?? null) : null));
  const hereAgent = here === null ? null : (latestAgents.get(here.name) ?? null);
  const hasField = refs !== null && namesIn(refs) > NAMES_AT_A_LOOK;
  const wellHeight = wellItems.reduce((sum, item) => sum + item.height, 0);
  return (
    <TooltipProvider delayDuration={300}>
      <aside
        ref={ref}
        id="git-side"
        data-testid="git-side"
        aria-label={t("side.title")}
        onKeyDown={(event) => {
          if (event.key === "Escape" && fold.isOver) fold.close();
        }}
        className={cn(
          GIT_EDGE,
          SIDE_INSET,
          GIT_PAGE_GROUND,
          "flex w-(--git-side) shrink-0 flex-col",
          fold.isOver ? "absolute inset-y-0 left-0 z-10 border-r border-[color:var(--color-border-strong)] shadow-elevation-1" : GIT_COLUMN_LINE,
        )}
      >
        <SideBand
          name={status.detached ? (status.headShortHash ?? "") : (status.branch ?? "")}
          isCommit={status.detached === true}
          upstream={status.detached ? null : (status.upstream ?? null)}
          facts={
            status.detached ? (
              <span className="truncate">{t("place.alone")}</span>
            ) : (
              <>
                <BranchFacts agent={hereAgent} commits={hereCommits} against={latestPast?.against ?? ""} quiet={INK.plain} />
                {hereCommits === null && latestPast !== undefined && here?.committedAt ? <span className="truncate">{t("side.lastCommitAt", { when: ageOf(here.committedAt) })}</span> : null}
              </>
            )
          }
          picker={picker}
          ageOf={ageOf}
          isReady={latestRefs !== null}
          isOpen={isHereOpen}
          fold={fold}
        />
        <div
          ref={bodyRef}
          onKeyDown={(event) => {
            onKeyDown(event);
            onFold(event);
          }}
          onBlur={() => setHasFocus(false)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <ul aria-label={t("side.title")} data-side-list="places" className={cn("relative my-2 shrink-0", OUTER_INSET)} style={{ height: places.length * PLACE_HEIGHT }}>
            {places.map((index, at) => stillLine(index, at * PLACE_HEIGHT, PLACE_HEIGHT))}
          </ul>
          {refs === null ? null : (
            <div data-testid="git-side-well" {...aim} className={cn("flex flex-col", WELL)} style={{ minHeight: Math.min(wellHeight, LEAST_WELL) + WELL_ROOM + (hasField ? FIELD_HEIGHT : 0) }}>
              {hasField ? (
                <div className="relative mr-2.5 ml-(--side-inset) shrink-0">
                  <Search aria-hidden size={ICON_SIZE.md} className={cn("pointer-events-none absolute top-1/2 left-2.5 z-1 -translate-y-1/2", INK.quiet)} />
                  <Input
                    type="search"
                    size="md"
                    aria-label={t("side.find")}
                    placeholder={t("side.find")}
                    data-testid="git-side-find"
                    value={typed}
                    onChange={(event) => {
                      setTyped(event.target.value);
                      bodyRef.current?.querySelector('[data-side-list="branches"]')?.scrollTo({ top: 0 });
                    }}
                    onKeyDown={onFieldKey}
                    className="[&_input]:pl-8 [&_input:placeholder-shown::-webkit-search-cancel-button]:hidden"
                  />
                </div>
              ) : null}
              <SideList name="branches" label={t("side.branches")} memory={`${vaultPath}:git-side`} items={wellItems} reach={reach} folded={folded} className={isLooking ? "mt-2" : undefined}>
                {drawLine}
              </SideList>
            </div>
          )}
          <div ref={footRef} data-testid="git-side-foot" className={cn("flex flex-[0_1_auto] flex-col overflow-hidden pt-2 pb-2.5", OUTER_INSET)} style={{ minHeight: foot.length * SIDE_ROW_HEIGHT + FOOT_ROOM }}>
            {foot.map(({ head, key, items }) => (
              <div key={key} className="contents">
                <ul data-foot-head="" aria-label={t(`side.${key as "tags"}`)} className="relative h-7 shrink-0">{stillLine(head, 0, SIDE_ROW_HEIGHT)}</ul>
                {items.length > 0 ? (
                  <SideList name={key} label={t(`side.${key as "tags"}`)} memory={`${vaultPath}:git-side:${key}`} items={items} reach={reach} folded={folded} className="git-fade-in max-h-56">
                    {drawLine}
                  </SideList>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </aside>
    </TooltipProvider>
  );
}
