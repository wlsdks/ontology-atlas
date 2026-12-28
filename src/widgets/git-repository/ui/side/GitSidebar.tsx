import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { PanelLeft, Search } from "lucide-react";
import { useTranslations } from "use-intl";

import type { ListedRefs, PastDefault } from "@/shared/contract/git-history";
import { cn } from "@/shared/lib/cn";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";
import { IconButton } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";
import { GIT_COLUMN_LINE, GIT_EDGE, GIT_PAGE_GROUND } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { AgentState } from "../../lib/agents-on-branches";
import { HISTORY, placeId, type GitPlace } from "../../lib/git-place";
import type { DroppedStash, LeftCommit } from "../../model/branch-acts";
import { foldsOver, namesIn, NAMES_AT_A_LOOK, rowOver, sideItems, sideRows, type SideRow } from "../../lib/side-rows";
import { useListWindow } from "../use-list-window";
import { SideLine } from "./SideLine";
import { useFoldMotion } from "./use-fold-motion";
import type { SideFold } from "./use-side-fold";

const NO_FOLDS: ReadonlyMap<string, boolean> = new Map();

/** Everything the repository names. One press opens it in the list beside, and changes nothing on disk. */
export function GitSidebar({ ref, vaultPath, refs, past, agents, dropped, left, changes, reading, place, fold, onOpen }: {
  ref: Ref<HTMLElement>;
  vaultPath: string;
  /** `null` until they are read. */
  refs: ListedRefs | null;
  /** Commits that the default branch does not hold, by branch. They come after the names, which never move for them. */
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
  onOpen: (place: GitPlace) => void;
}) {
  const t = useTranslations("atlasGit");
  const [folds, setFolds] = useArrivalMemory<ReadonlyMap<string, boolean>>(`${vaultPath}:git-folds`, NO_FOLDS);
  const [typed, setTyped] = useState("");
  const openId = placeId(place);
  /** What stands over the open entry opens with it, and stays so when another one is opened. */
  const [shown, setShown] = useState<string | null>(null);
  if (refs !== null && shown !== openId) {
    setShown(openId);
    const closed = foldsOver(refs, place).filter((key) => folds.get(key) !== true);
    if (closed.length > 0) setFolds(new Map([...folds, ...closed.map((key) => [key, true] as const)]));
  }

  const rows = useMemo(() => sideRows({ refs, folds, typed, changes, hasOntology: reading !== null, dropped: dropped.map(({ stash }) => stash), left }), [refs, folds, typed, changes, reading, dropped, left]);
  const { items, itemOfRow } = useMemo(() => {
    const lines = sideItems(rows);
    const places: number[] = [];
    for (const [at, line] of lines.entries()) if (line.kind === "row") places[line.index] = at;
    return { items: lines, itemOfRow: places };
  }, [rows]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const keptScroll = useKeptScroll(`${vaultPath}:git-side`, scrollRef);
  /** How often a person folded or unfolded something. */
  const [folded, setPressed] = useState(0);
  const [focused, setFocused] = useState<number | null>(null);
  const { listRef, height, drawn, rendered, showItem } = useListWindow(items, scrollRef, focused === null ? null : (itemOfRow[focused] ?? null));
  const lines = drawn.flatMap(({ item, key, top }) => (item.kind === "row" ? [{ key, top, height: item.height, index: item.index, row: rows[item.index]! }] : []));
  const leaving = useFoldMotion(listRef, lines, folded);
  const showRow = useCallback((index: number) => showItem(itemOfRow[index] ?? 0), [showItem, itemOfRow]);
  /** After a switch the checked-out branch stands first, so the list goes to it at once. */
  const checkedOut = refs?.head.kind === "branch" ? refs.head.name : null;
  const wasCheckedOut = useRef(checkedOut);
  useLayoutEffect(() => {
    if (checkedOut === null || wasCheckedOut.current === checkedOut) return;
    const isFirst = wasCheckedOut.current === null;
    wasCheckedOut.current = checkedOut;
    const at = rows.findIndex((row) => row.kind === "name" && row.branch?.isCurrent === true);
    if (!isFirst && at !== -1) showRow(at);
  }, [checkedOut, rows, showRow]);
  const { onKeyDown, onRowFocus, tabIndexOf } = useRovingRows({ count: rows.length, listRef, scrollToRow: showRow, rendered });
  const onFocus = useCallback(
    (index: number) => {
      setFocused(index);
      onRowFocus(index);
    },
    [onRowFocus],
  );
  const intent = useFocusIntent();
  const focusRow = (index: number) => {
    showRow(index);
    intent.focus(() => listRef.current?.querySelector<HTMLElement>(`[data-row-index="${index}"]`), { preventScroll: true });
  };

  const setFold = (key: string, isOpen: boolean) => setFolds(new Map(folds).set(key, isOpen));
  const press = (row: SideRow) => {
    if (row.kind === "section" || row.kind === "folder") {
      // While the field holds words everything found stands open.
      if (typed.trim() !== "") return;
      setFold(row.key, !row.isOpen);
      setPressed((times) => times + 1);
    } else if (row.kind === "place" || row.kind === "name") {
      onOpen(row.place);
      fold.close();
    } else if (row.kind === "head") {
      onOpen(HISTORY);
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
    const folds = row.kind === "section" || row.kind === "folder";
    if (event.key === "ArrowRight") {
      if (!folds) return;
      if (row.isOpen) focusRow(index + 1);
      else press(row);
    } else if (folds && row.isOpen && typed.trim() === "") press(row);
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
      focusRow(typed.trim() === "" || first === -1 ? 0 : first);
    } else if (event.key === "Enter" && typed.trim() !== "" && first !== -1) {
      event.preventDefault();
      press(rows[first]!);
    }
  };

  const hasField = refs !== null && namesIn(refs) > NAMES_AT_A_LOOK;
  return (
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
        GIT_PAGE_GROUND,
        "flex w-(--git-side) shrink-0 flex-col",
        fold.isOver ? "absolute inset-y-0 left-0 z-10 border-r border-[color:var(--color-border-strong)] shadow-elevation-1" : GIT_COLUMN_LINE,
      )}
    >
      <div className="relative flex h-(--page-toolbar-height) shrink-0 items-center gap-1.5 pr-3 pl-[calc(var(--git-edge)-2rem)]">
        {hasField ? (
          <>
            <Search aria-hidden size={ICON_SIZE.md} className="pointer-events-none absolute left-[calc(var(--git-edge)-1.375rem)] z-1 text-[color:var(--color-text-tertiary)]" />
            <Input
              type="search"
              size="md"
              aria-label={t("side.find")}
              placeholder={t("side.find")}
              data-testid="git-side-find"
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
                scrollRef.current?.scrollTo({ top: 0 });
              }}
              onKeyDown={onFieldKey}
              className="min-w-0 flex-1 [&_input]:pl-8 [&_input:placeholder-shown::-webkit-search-cancel-button]:hidden"
            />
          </>
        ) : null}
        <IconButton label={t("side.fold")} size="sm" tone="muted" hoverInk="strong" hoverSurface="lift" data-testid="git-side-fold" aria-controls="git-side" aria-expanded onClick={fold.toggle} className="ml-auto size-7 shrink-0">
          <PanelLeft aria-hidden size={ICON_SIZE.md} />
        </IconButton>
      </div>
      <div ref={keptScroll} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 [scrollbar-width:none]">
        <ul
          ref={listRef}
          aria-label={t("side.title")}
          onKeyDown={(event) => {
            onKeyDown(event);
            onFold(event);
          }}
          onBlur={() => setFocused(null)}
          className="relative transition-none"
          style={{ height }}
        >
          {lines.map(({ key, top, height, index, row }) => {
            const isOpen = (row.kind === "place" || row.kind === "name") && row.key === openId;
            return (
              <SideLine key={key} row={row} index={index} top={top} height={height} isOpen={isOpen} reading={reading} past={past} agents={agents} tabIndex={tabIndexOf(index)} onFocus={onFocus} onPress={() => press(row)} />
            );
          })}
          {leaving.map(({ key, top, height, row }) => (
            <SideLine key={`leaving ${key}`} isLeaving row={row} index={-1} top={top} height={height} isOpen={false} reading={reading} past={past} agents={agents} tabIndex={-1} onFocus={onFocus} onPress={() => {}} />
          ))}
        </ul>
      </div>
    </aside>
  );
}
