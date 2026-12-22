import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useState, type Ref, type RefObject } from "react";
import { useFormatter, useTranslations } from "use-intl";

import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { MOTION } from "@/shared/motion/tokens";

import { commitItems } from "../../lib/list-items";
import type { PastCommits } from "../../model/use-past-commits";
import type { ListHandle } from "../files/use-file-rows";
import { ListHeading } from "../ListLine";
import { useListWindow } from "../use-list-window";
import { CommitRow } from "./CommitRow";

/** Fewer commits than this below the last drawn one ask for the next page. */
const ROWS_AHEAD = 40;
const LET_GO: KeyframeAnimationOptions = { duration: MOTION.settle.duration * 1_000, easing: `cubic-bezier(${MOTION.settle.ease.join(", ")})` };

/** The commits that are read, a heading for each day; a search's answer says the date on each row. */
export function CommitList({ ref, past, ownName, opened, made, room, scrollRef, onMadeShown, onOpen, onNearEnd, onEscape }: {
  ref?: Ref<Pick<ListHandle, "focus">>;
  past: PastCommits;
  /** The name this repository commits with: on two hundred rows it says nothing. */
  ownName: string | null;
  opened: string | null;
  /** The commit just made here, whose row stands out for a moment. */
  made: string | null;
  /** Its row was drawn: it stands out once. */
  onMadeShown: () => void;
  room: number;
  scrollRef: RefObject<HTMLElement | null>;
  onOpen: (hash: string) => void;
  onNearEnd: () => void;
  onEscape: () => void;
}) {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  const { commits, query, more } = past;
  const { items, itemOfRow } = useMemo(() => {
    const thisYear = new Date().getFullYear();
    const dayOf = (isoTime: string) => {
      const day = new Date(isoTime);
      return format.dateTime(day, { month: "long", day: "numeric", ...(day.getFullYear() === thisYear ? {} : { year: "numeric" }) });
    };
    // A search's count takes the first day's place, so nothing under the field moves while somebody types.
    const count = more ? t("history.foundMore", { count: commits.length }) : t("history.found", { count: commits.length });
    const lines = commitItems(commits, query === null ? dayOf : () => count);
    const places: number[] = [];
    for (const [place, line] of lines.entries()) if (line.kind === "row") places[line.index] = place;
    return { items: lines, itemOfRow: places };
  }, [commits, query, more, format, t]);
  const whenOf = (isoTime: string) => {
    const at = new Date(isoTime);
    if (query === null) return format.dateTime(at, { hour: "numeric", minute: "2-digit" });
    return format.dateTime(at, { month: "long", day: "numeric", ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
  };

  const [focused, setFocused] = useState<number | null>(null);
  const { listRef, height, drawn, rendered, showItem } = useListWindow(items, scrollRef, focused === null ? null : (itemOfRow[focused] ?? null));
  const showRow = useCallback((index: number) => showItem(itemOfRow[index] ?? 0), [showItem, itemOfRow]);
  const { onKeyDown, onRowFocus, tabIndexOf } = useRovingRows({ count: commits.length, listRef, scrollToRow: showRow, rendered });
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
      const index = commits.findIndex((commit) => commit.hash === hash);
      if (index === -1) return;
      showRow(index);
      intent.focus(() => listRef.current?.querySelector<HTMLElement>(`[data-row-index="${index}"]`), { preventScroll: true });
    },
  }), [commits, showRow, listRef, intent]);

  const isReduced = usePrefersReducedMotion();
  useLayoutEffect(() => {
    const row = made === null ? null : listRef.current?.querySelector<HTMLElement>(`[data-commit="${made}"]`);
    if (!row) return;
    if (!isReduced) row.animate?.([{ backgroundColor: "var(--color-elevated)" }, {}], LET_GO);
    onMadeShown();
  }, [made, commits, listRef, isReduced, onMadeShown]);

  const lastDrawn = drawn.findLast((line) => line.item.kind === "row")?.item;
  const isNearEnd = past.more && lastDrawn?.kind === "row" && lastDrawn.index >= commits.length - ROWS_AHEAD;
  useEffect(() => {
    if (isNearEnd) onNearEnd();
  }, [isNearEnd, onNearEnd]);

  return (
    <ul
      ref={listRef}
      aria-label={t("history.title")}
      data-testid="git-commits"
      onKeyDown={(event) => {
        if (event.key === "Escape") onEscape();
        else onKeyDown(event);
      }}
      onBlur={() => setFocused(null)}
      className="relative transition-none"
      style={{ height }}
    >
      {drawn.map(({ item, key, top }) => {
        if (item.kind === "heading") return <ListHeading key={key} top={top} height={item.height} text={item.text} live={query !== null} />;
        if (item.kind === "gap") return null;
        const commit = commits[item.index]!;
        return (
          <CommitRow
            key={key}
            commit={commit}
            index={item.index}
            top={top}
            height={item.height}
            when={whenOf(commit.isoTime)}
            author={commit.author === ownName ? null : commit.author}
            found={query}
            room={room}
            isOpen={commit.hash === opened}
            tabIndex={tabIndexOf(item.index)}
            onOpen={onOpen}
            onFocus={onFocus}
          />
        );
      })}
    </ul>
  );
}
