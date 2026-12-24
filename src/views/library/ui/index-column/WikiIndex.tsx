import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useLocale, useTranslations } from "use-intl";

import type { LibraryWikiPage } from "@/entities/docs-vault";
import { useLibraryAnswer, type LibraryUiModel, type LintFinding } from "@/features/library";
import type { LibraryQuestion, WikiRow, WikiRowGroup } from "@/shared/lib/open-vault/library-protocol";
import { useSurfaceSwap } from "@/shared/lib/render-timing/use-presence";
import { useVisibleClock } from "@/shared/lib/render-timing/use-visible-clock";
import { useStaggerOnce } from "@/shared/motion/stagger";
import { Button } from "@/shared/ui";

import { wikiIndexItems, type WikiIndexItem } from "../../lib/wiki/wiki-index";
import { arrivalStep, groupLabel, itemKey, wikiRowText } from "../../model/index-column/wiki-index-rows";
import { IndexFrame, INDEX_VIEW, MATCHES_VIEW, frameSelector, type ViewKey } from "./IndexFrame";
import { IndexGroupChip, IndexGroupHeading, IndexGroupMore } from "./IndexGroup";
import { IndexRow } from "./IndexRow";
import type { StopProps } from "./WindowedItems";

const CLOCK_TICK_MS = 60_000;

export interface WikiIndexProps {
  model: Pick<LibraryUiModel, "wikiPages" | "pagesBySlug" | "asked" | "verdicts" | "sources" | "structural">;
  /** The latest Check wiki's findings; keep the array stable between Checks. */
  findings: readonly LintFinding[];
  /** The open folder's identity: the arrival plays once per folder. */
  vaultScope: string;
  selectedSlug: string | null;
  onOpenPage: (slug: string) => void;
  onOpenCheckResults: () => void;
  /** The first-day press: to Sources when there are sources, else adding them. */
  onEmptyPress: () => void;
  /** Pages read so far while the folder is still being read; null once it is read. */
  readingCount: number | null;
  /** The filter's matches in rank order, drawn with the same rows in place of the groups; null when no filter is typed. */
  matches?: readonly LibraryWikiPage[] | null;
  /** The saved answers a new one waits for. */
  newAnswers: ReadonlySet<string>;
}

const NO_ITEMS: readonly WikiIndexItem[] = Object.freeze([]);
const NO_GROUPS: readonly WikiRowGroup[] = Object.freeze([]);

/** A group shown alone lists its rows under the chip, which names it, so it has no heading row. */
function groupItems(group: WikiRowGroup | null): readonly WikiIndexItem[] {
  return group ? wikiIndexItems([group]).filter((item) => item.type !== "heading") : NO_ITEMS;
}

interface AloneView {
  scope: string;
  key: string;
  /** Where the group's heading was drawn, so the chip rises from it; null when it was off screen. */
  headingTop: number | null;
}

export function WikiIndex({
  model,
  findings,
  vaultScope,
  selectedSlug,
  onOpenPage,
  onOpenCheckResults,
  onEmptyPress,
  readingCount,
  matches = null,
  newAnswers,
}: WikiIndexProps) {
  const t = useTranslations("library");
  const locale = useLocale();
  const [alone, setAlone] = useState<AloneView | null>(null);
  const aloneKey = alone?.scope === vaultScope ? alone.key : null;
  // The group a swap is fading out stays asked for until another one opens, so it leaves with its rows.
  const [whole, setWhole] = useState<string | null>(null);
  if (aloneKey !== null && whole !== aloneKey) setWhole(aloneKey);
  const question = useMemo<Extract<LibraryQuestion, { asks: "wiki-column" }>>(
    () => ({
      asks: "wiki-column",
      findings: findings.map(({ code, pages }) => ({ code, pages: [...pages] })),
      whole: aloneKey ?? whole,
      named: matches?.map((page) => page.slug) ?? [],
    }),
    [aloneKey, findings, matches, whole],
  );
  const column = useLibraryAnswer(model.asked, question).held?.reply ?? null;

  const nowMs = useVisibleClock(CLOCK_TICK_MS);

  // The first draw waits for the first check results, so "Needs a look" does not push the column down.
  const judged = model.verdicts.size > 0 || model.structural.unmeasured.length === 0;
  const groups = judged && column ? column.groups : NO_GROUPS;
  const groupOf = (key: string | null): WikiRowGroup | null => (key !== null && column?.whole?.key === key ? column.whole : null);
  // Until its rows land, a group opens with the ones already drawn.
  const aloneGroup = groupOf(aloneKey) ?? (aloneKey === null ? null : groups.find((group) => group.key === aloneKey) ?? null);
  if (alone && column && !aloneGroup) setAlone(null);
  const indexItems = useMemo(() => wikiIndexItems(groups), [groups]);

  const matchItems = useMemo(() => {
    if (!matches || !column) return NO_ITEMS;
    const rows = new Map<string, WikiRow>();
    for (const row of [...column.groups.flatMap((group) => group.rows), ...column.named]) rows.set(row.slug, row);
    const items: WikiIndexItem[] = [];
    for (const { slug } of matches) {
      const row = rows.get(slug);
      if (row) items.push({ type: "row", group: row.group, row });
    }
    return items;
  }, [column, matches]);

  const viewKey: ViewKey = matches ? MATCHES_VIEW : aloneGroup ? aloneGroup.key : INDEX_VIEW;
  const { leaving } = useSurfaceSwap<ViewKey>(viewKey);
  const leavingAlone = leaving && leaving !== INDEX_VIEW && leaving !== MATCHES_VIEW ? leaving : null;
  const leavingGroup = groupOf(leavingAlone);
  const aloneItems = useMemo(() => groupItems(aloneGroup), [aloneGroup]);
  const leavingItems = useMemo(() => groupItems(leavingGroup), [leavingGroup]);
  const itemsOf = (view: ViewKey): readonly WikiIndexItem[] =>
    view === INDEX_VIEW ? indexItems : view === MATCHES_VIEW ? matchItems : view === aloneGroup?.key ? aloneItems : view === leavingGroup?.key ? leavingItems : NO_ITEMS;
  const views = [viewKey, leaving].filter((view): view is ViewKey => view !== null).sort((a, b) => (a === INDEX_VIEW ? -1 : b === INDEX_VIEW ? 1 : 0));

  const rootRef = useRef<HTMLDivElement | null>(null);
  /** The index's scroll while a group is shown alone, restored when it closes. */
  const indexScrollRef = useRef(0);
  /** The scroll and focus a swap lands on: the pressed line leaves, so focus would fall to the page. */
  const pendingSwapRef = useRef<{ scrollTop: number; focus: string | null; mounts?: string } | null>(null);
  const intent = useFocusIntent();
  const currentScroller = () => rootRef.current?.querySelector<HTMLElement>(`${frameSelector(viewKey)} [data-index-scroller]`) ?? null;
  const showAlone = (key: string) => {
    indexScrollRef.current = currentScroller()?.scrollTop ?? 0;
    const heading = rootRef.current?.querySelector(`${frameSelector(INDEX_VIEW)} [data-index-heading-of="${CSS.escape(key)}"]`);
    pendingSwapRef.current = { scrollTop: 0, focus: "[data-index-chip]" };
    setAlone({ scope: vaultScope, key, headingTop: heading ? heading.getBoundingClientRect().top : null });
  };
  // Typing in the filter leaves the index from wherever it stood; clearing the field lands there again.
  const lastViewRef = useRef<ViewKey>(viewKey);
  useLayoutEffect(() => {
    const was = lastViewRef.current;
    lastViewRef.current = viewKey;
    if (was === viewKey) return;
    if (viewKey === MATCHES_VIEW && was === INDEX_VIEW) {
      indexScrollRef.current = rootRef.current?.querySelector<HTMLElement>(`${frameSelector(INDEX_VIEW)} [data-index-scroller]`)?.scrollTop ?? 0;
    }
    if (was === MATCHES_VIEW && viewKey === INDEX_VIEW) pendingSwapRef.current = { scrollTop: indexScrollRef.current, focus: null };
  }, [viewKey]);
  const clearAlone = () => {
    if (aloneKey) pendingSwapRef.current = { scrollTop: indexScrollRef.current, focus: `[data-index-group="${CSS.escape(aloneKey)}"] [data-index-more]`, mounts: moreTarget(aloneKey) };
    setAlone(null);
  };
  useLayoutEffect(() => {
    const pending = pendingSwapRef.current;
    const frame = rootRef.current?.querySelector<HTMLElement>(frameSelector(viewKey));
    const scroller = frame?.querySelector<HTMLElement>("[data-index-scroller]");
    if (!pending || !frame || !scroller) return undefined;
    pendingSwapRef.current = null;
    scroller.scrollTop = pending.scrollTop;
    if (pending.focus === null) return undefined;
    const focus = pending.focus;
    // At once when the target is drawn, so the next key lands; a windowed one mounts after the
    // scroll reaches its window, and takes focus as it does.
    const target = frame.querySelector<HTMLElement>(focus);
    if (target) target.focus({ preventScroll: true });
    else if (pending.mounts) intent.focus(pending.mounts, { preventScroll: true });
    return undefined;
  }, [intent, viewKey]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || !aloneGroup || viewKey !== aloneGroup.key) return;
    event.stopPropagation();
    clearAlone();
  };

  const arrivalIds = useMemo(() => indexItems.map(itemKey), [indexItems]);
  const arrival = useStaggerOnce({ vaultKey: vaultScope, listKey: "wiki-index", ids: arrivalIds });

  if (model.wikiPages.length === 0) {
    return (
      <div data-testid="wiki-index" data-state="empty" className="px-4 pt-[22px]">
        <h3 className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t("wikiIndex.empty.title")}</h3>
        <p className="mt-1.5 text-label text-[color:var(--color-text-tertiary)]">{t("wikiIndex.empty.body")}</p>
        <Button size="sm" variant="outline" className="mt-3" onClick={onEmptyPress}>
          {model.sources.length > 0 ? t("wikiIndex.empty.toSources") : t("sources.add")}
        </Button>
      </div>
    );
  }

  /** `current` is false for the view a swap is fading out: inert, so it names no row by test id. */
  const renderItem = (item: WikiIndexItem, stop: StopProps | null, current: boolean) => {
    const key = itemKey(item);
    const enter = arrival(key, arrivalStep(item.group));
    if (item.type === "heading") {
      return (
        <div key={key} data-glide-key={key} data-index-heading-of={item.group}>
          <div className={enter.className} style={enter.style}>
            <IndexGroupHeading label={groupLabel(item.group, t)} count={item.count} locale={locale} />
          </div>
        </div>
      );
    }
    if (item.type === "more") {
      const attention = item.group === "attention";
      return (
        <div key={key} data-glide-key={key} data-index-group={item.group}>
          <div className={enter.className} style={enter.style}>
            <IndexGroupMore
              buttonRef={intent.target(moreTarget(item.group))}
              label={attention ? t("wikiIndex.attentionAll", { count: item.count }) : t("wikiIndex.showAll", { count: item.count })}
              onPress={attention ? onOpenCheckResults : () => showAlone(item.group)}
              {...stop!}
            />
          </div>
        </div>
      );
    }
    const { row } = item;
    const hasNewAnswer = newAnswers.has(row.slug);
    const { needsLook, detail, date, label } = wikiRowText({ row, page: model.pagesBySlug.get(row.slug), hasNewAnswer, nowMs, locale, t });
    return (
      <div key={key} data-glide-key={key} data-index-slug={row.slug} data-index-group={item.group}>
        <div className={enter.className} style={enter.style}>
          <IndexRow
            title={row.title}
            detail={detail}
            isNews={hasNewAnswer}
            date={date}
            attention={needsLook}
            selected={row.slug === selectedSlug}
            label={label}
            onPress={() => onOpenPage(row.slug)}
            testId={current ? `library-wiki-${row.slug}` : undefined}
            {...stop!}
          />
        </div>
      </div>
    );
  };

  const readingLine = readingCount !== null ? (
    <p data-testid="wiki-index-reading" className="px-4 pt-2 text-label tabular-nums text-[color:var(--color-text-tertiary)]">
      {t("wikiIndex.reading", { count: readingCount })}
    </p>
  ) : null;

  return (
    <div
      ref={rootRef}
      data-testid="wiki-index"
      data-state={matches ? "matches" : aloneGroup ? "alone" : "index"}
      className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)]"
      onKeyDown={onKeyDown}
    >
      {views.map((view) => {
        const group = view === INDEX_VIEW || view === MATCHES_VIEW ? null : view === aloneGroup?.key ? aloneGroup : leavingGroup;
        const chip = group ? (
          <IndexGroupChip
            label={groupLabel(group.key, t)}
            count={group.count}
            clearLabel={t("wikiIndex.groupClear")}
            onClear={clearAlone}
            locale={locale}
          />
        ) : null;
        return (
          <IndexFrame
            key={view}
            view={view}
            current={view === viewKey}
            fadeIn={leaving !== null}
            quick={view === MATCHES_VIEW || leaving === MATCHES_VIEW}
            chipFromTop={view === aloneGroup?.key ? alone?.headingTop ?? null : null}
            chip={chip}
            items={itemsOf(view)}
            label={group ? groupLabel(group.key, t) : view === MATCHES_VIEW ? t("wiki.listAria") : undefined}
            renderItem={renderItem}
            footer={readingLine}
          />
        );
      })}
    </div>
  );
}

/** The focus-intent key of a group's "show all" line, which a closed group hands focus back to. */
function moreTarget(group: string): string {
  return `more:${group}`;
}
