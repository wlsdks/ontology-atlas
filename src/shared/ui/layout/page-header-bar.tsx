import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';

import { cn } from '@/shared/lib/cn';
import { usePageFolds, type FoldLine } from '@/shared/lib/navigation/use-page-folds';

import { useFolderCrumb } from './folder-crumb';
import { metaFitsInline } from './page-header-meta-fit';
import { useFolderGivesWay } from './use-folder-gives-way';

/** The Harness shell pays the 1600px column cap as a gutter, measured against its own `@container/harness`. */
export const HARNESS_GUTTER_X =
  'px-5 md:px-[max(2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]' as const;

/**
 * `page` pays `PAGE_FRAME`'s column cap as a gutter, so the title starts at one x on every destination
 * and the divider meets both edges; a narrower body centres beneath it. The bar is chrome: a body
 * that composes wider keeps its own gutter beneath and never hands it to the bar, or the title
 * leaves its x once the pane outgrows the cap.
 */
export const PAGE_HEADER_FRAMES = {
  harness: HARNESS_GUTTER_X,
  page: 'px-5 md:px-[max(2.5rem,calc((100%_-_var(--page-max))/2_+_2.5rem))]',
  /**
   * For a body of panes that start at the rail and meet every edge (Needs you): `page`'s gutter,
   * stopped at 4.5rem, so on a wide window the title keeps to the text edge of the first pane.
   */
  panes: 'px-5 md:px-[max(2.5rem,min(4.5rem,calc((100%_-_var(--page-max))/2_+_2.5rem)))]',
} as const;

/** The same gutters at the title bar's end, wider while the shell stands something there (`TITLE_BAR_END_ROOM_VAR`). */
const TITLE_ROW_ENDS = {
  harness: 'pr-[max(var(--app-title-bar-end-room,0px),1.25rem)] md:pr-[max(var(--app-title-bar-end-room,0px),2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]',
  page: 'pr-[max(var(--app-title-bar-end-room,0px),1.25rem)] md:pr-[max(var(--app-title-bar-end-room,0px),2.5rem,calc((100%_-_var(--page-max))/2_+_2.5rem))]',
  panes: 'pr-[max(var(--app-title-bar-end-room,0px),1.25rem)] md:pr-[max(var(--app-title-bar-end-room,0px),2.5rem,min(4.5rem,calc((100%_-_var(--page-max))/2_+_2.5rem)))]',
} as const satisfies Record<keyof typeof PAGE_HEADER_FRAMES, string>;

export type PageHeaderFrame = keyof typeof PAGE_HEADER_FRAMES;

/** For an action's two forms: `gone` leaves once the title bar has folded its actions, `only` stands from then. */
export const ACTIONS_FOLDED = {
  gone: 'in-[[data-actions-folded]]:hidden',
  only: 'not-in-[[data-actions-folded]]:hidden',
} as const;

/** The page's name at a UI step: the bar says where you are; it is not the page's headline. */
const BAR_TITLE =
  'text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' as const;

/** A screen above this one, named before it and pressed to go there. */
export const TITLE_BAR_CRUMB =
  '-mx-1.5 shrink-0 whitespace-nowrap rounded-chip px-1.5 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]' as const;

/**
 * The one title bar of a workbench page, `--app-title-bar-height` tall: the open folder's switcher
 * and the page's name read as a breadcrumb, a fact on their baseline, and the page's actions on the
 * right. A page with views adds a toolbar row under it, `--page-toolbar-height` tall: the views
 * (`TabBar placement="toolbar"`) on the left and the actions, now the view's own, on the right. In
 * the installed app a press on anything in the title bar but a control moves the window
 * (`data-tauri-drag-region="deep"`). No lede lives here; it is the first line of the body. Where the
 * meta no longer fits on the row beside the rest at their natural widths, it moves to a line
 * directly under the bar: nothing is hidden and nothing shrinks.
 */
export function PageHeaderBar({
  frame,
  title,
  parent,
  tabs,
  meta,
  actions,
  door,
  columns,
  list,
  onMetaAway,
  hasFoldedActions = false,
  foldsAt = 'fold',
  isOverFolders = false,
  tabsTestId,
  titleClassName,
  titleAs: Title = 'h1',
  className,
}: {
  frame: PageHeaderFrame;
  title: string;
  /** The page this one was opened from, before its name; a press goes back to it. */
  parent?: { label: string; testId: string; onOpen: () => void };
  /** The page's views; they and the actions then stand in the toolbar row under the title bar. */
  tabs?: ReactNode;
  /** A live fact on the title's baseline, styled by the caller; it fades in when it arrives. */
  meta?: ReactNode;
  actions?: ReactNode;
  /** What opens a surface beside the page: at the title bar's end on every page, tabs or not. */
  door?: ReactNode;
  /**
   * What stands over the body's columns, placed by the caller from the page's left edge, so it keeps its place
   * whatever the page's name is. The folder's icon begins where the names of the list under it do. `from` is
   * where the columns begin: the folder's name gives way before it, and the words that open one stand in its
   * icon's name alone.
   */
  columns?: { from: number; content: ReactNode };
  /**
   * The press that brings back the list a narrow page leaves out (`PageListButton`). Such a page keeps its fact on the
   * row: the folder's name goes first, then the caller cuts what it can.
   */
  list?: ReactNode;
  /** On such a page the fact leaves whole when it does not fit, and the caller says it another way; stable. */
  onMetaAway?: (isAway: boolean) => void;
  /** On such a page the actions fold when they do not fit: the caller draws both forms and hides one by `ACTIONS_FOLDED`. */
  hasFoldedActions?: boolean;
  /** Where the page leaves its list out. */
  foldsAt?: FoldLine;
  /** The page shows several folders at once, so the one in front is not named before its title. */
  isOverFolders?: boolean;
  tabsTestId?: string;
  titleClassName?: string;
  /** `p` where the pane below already owns the page's one h1. */
  titleAs?: 'h1' | 'p';
  className?: string;
}) {
  const folder = useFolderCrumb('bar');
  const crumb = isOverFolders ? null : folder;
  const rowRef = useRef<HTMLDivElement>(null);
  const metaRef = useRef<HTMLDivElement>(null);
  const keepsRow = usePageFolds(foldsAt) && Boolean(list);
  const place = useMetaPlace(rowRef, metaRef, Boolean(meta) && !keepsRow);
  useFolderGivesWay(rowRef, keepsRow, onMetaAway ? 'data-fact-away' : hasFoldedActions ? 'data-actions-folded' : null, onMetaAway);
  // What sticks inside the page stops below the line under the bar too, not only below the bar.
  const belowHeight = place.below ? place.height : 0;
  useLayoutEffect(() => {
    const page = rowRef.current?.closest<HTMLElement>('[data-page-header-bar]')?.parentElement;
    if (!page || !belowHeight) return undefined;
    page.style.setProperty('--page-header-below', `${belowHeight}px`);
    return () => { page.style.removeProperty('--page-header-below'); };
  }, [belowHeight]);
  // One element in both places, so a move keeps focus, an open popover and the arrival fade's end.
  const metaStyle: CSSProperties | undefined = place.below ? { paddingLeft: place.left, paddingRight: place.right } : undefined;
  return (
    <>
      <TitleBarFrame className={className}>
        <div ref={rowRef} data-page-header-row style={columns ? { maxWidth: columns.from } : undefined} className={cn('flex h-full items-center gap-5 data-[folder-name-away]:[&_[data-folder-seat]_[data-chip-label]]:hidden data-[folder-name-away]:[&_[data-chip-picture]]:block data-[fact-away]:[&_[data-page-header-meta]]:hidden', PAGE_HEADER_FRAMES[frame], TITLE_ROW_ENDS[frame], columns && 'pl-11 pr-0 md:pl-11 md:pr-0')}>
          <div data-page-header-crumbs className={cn('flex items-baseline gap-2', columns ? 'min-w-0 [&_:has([data-chip-label])]:min-w-0 [&_:has([data-chip-label])]:shrink [&_[data-open-folder-label]]:sr-only [&_[data-crumb-words]]:sr-only [&_[data-crumb-picture]]:inline-block' : 'shrink-0')}>
            {crumb ? (
              <>
                <FolderCrumbSeat crumb={crumb} />
                <span aria-hidden className="text-body leading-body text-[color:var(--color-text-quaternary)] max-lg:hidden">/</span>
              </>
            ) : null}
            {parent ? (
              <>
                <button
                  type="button"
                  data-testid={parent.testId}
                  onClick={parent.onOpen}
                  className={TITLE_BAR_CRUMB}
                >
                  {parent.label}
                </button>
                <span aria-hidden className="text-body leading-body text-[color:var(--color-text-quaternary)]">/</span>
              </>
            ) : null}
            <Title data-page-title className={cn(BAR_TITLE, 'shrink-0 whitespace-nowrap', titleClassName)}>{title}</Title>
            {list}
            {meta ? (
              <div
                ref={metaRef}
                data-page-header-meta=""
                data-page-header-meta-place={place.below ? 'below' : 'row'}
                style={metaStyle}
                className={cn(
                  'motion-swap-in flex items-baseline',
                  // Under the bar it hangs from the bar's lower edge on the row's own gutter; the space
                  // after the bar holds its height in the page's flow.
                  place.below ? 'absolute inset-x-0 top-full mt-px min-w-0 bg-[color:var(--color-canvas)] py-2' : 'ml-1 shrink-0',
                )}
              >
                {meta}
              </div>
            ) : null}
          </div>
          {/*
            Alone beside the title, the actions are bounded by the row, so a child that declares
            `min-w-0` gives way inside it instead of past the edge.
          */}
          {(actions && !tabs) || door ? (
            <div className="ml-auto flex min-w-0 items-center gap-2">
              {tabs ? null : actions}
              {door}
            </div>
          ) : null}
        </div>
        {columns?.content}
      </TitleBarFrame>
      {place.below ? <div aria-hidden data-page-header-meta-space="" className="shrink-0" style={{ height: place.height }} /> : null}
      {tabs ? (
        /* A row whose hosts hold nothing to press yet (Library's portals before they fill) folds away. */
        <div
          data-page-toolbar=""
          className={cn(
            'sticky top-[var(--app-title-bar-height)] z-20 flex h-[var(--page-toolbar-height)] shrink-0 items-stretch gap-4 border-b border-[color:var(--color-divider)] bg-[color:var(--color-canvas)] [&:not(:has(button,a,input,select,[role=tab]))]:hidden',
            PAGE_HEADER_FRAMES[frame],
          )}
        >
          {/* Beside the actions, the views give way: their strip scrolls under its edge fade. */}
          <div data-testid={tabsTestId} className="flex min-w-0 items-center">
            {tabs}
          </div>
          {actions ? <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
    </>
  );
}

/**
 * The title bar of a pane that is no page yet, such as a folder that is opening: the folder alone,
 * busy, where the page's bar will hold it, so the chip that started a switch stays in view.
 */
export function FolderTitleBar() {
  const crumb = useFolderCrumb('bar');
  return (
    <TitleBarFrame>
      <div className={cn('flex h-full items-center', PAGE_HEADER_FRAMES.page)}>
        {crumb ? <FolderCrumbSeat crumb={crumb} /> : null}
      </div>
    </TitleBarFrame>
  );
}

function TitleBarFrame({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      data-page-header-bar=""
      data-tauri-drag-region="deep"
      className={cn('sticky top-0 z-20 h-[var(--app-title-bar-height)] shrink-0 border-b border-[color:var(--color-divider)] bg-[color:var(--color-canvas)]', className)}
    >
      {children}
    </div>
  );
}

/** Below `lg` no chrome names the folder. The chip's inset hangs left so its name starts on the gutter. */
function FolderCrumbSeat({ crumb }: { crumb: ReactNode }) {
  return <div data-folder-seat="" className="-ml-2 flex max-lg:hidden">{crumb}</div>;
}

/** The inline meta's `ml-1`, which stands before it on the row only. */
const META_MARGIN_PX = 4;

/**
 * The meta's natural width: the span of its own children, so the full-width line it stands on under
 * the bar, or a popover it holds (hidden, or open past its box), does not count.
 */
function metaNaturalWidth(meta: HTMLElement): number {
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  const range = document.createRange();
  for (const node of meta.childNodes) {
    let box: DOMRect | null = null;
    if (node instanceof Element) box = node.getBoundingClientRect();
    else if (node instanceof Text && node.data.trim() && typeof range.getBoundingClientRect === 'function') {
      range.selectNodeContents(node);
      box = range.getBoundingClientRect();
    }
    if (!box || box.width === 0) continue;
    left = Math.min(left, box.left);
    right = Math.max(right, box.right);
  }
  return right > left ? right - left : 0;
}

/**
 * Whether the meta belongs under the bar, or `null` before the row and meta are laid out. The
 * actions may already give way inside the row, so theirs is the larger of box and content.
 */
function metaGoesBelow(row: HTMLElement | null, meta: HTMLElement | null): boolean | null {
  const crumbs = row?.querySelector<HTMLElement>('[data-page-header-crumbs]');
  const title = row?.querySelector<HTMLElement>('[data-page-title]');
  // A row with no width is not laid out (hidden, or a test's document): nothing to decide yet.
  if (!row || !meta || !crumbs || !title || row.clientWidth === 0) return null;
  const rowStyle = getComputedStyle(row);
  return !metaFitsInline({
    titleEnd: title.getBoundingClientRect().right - row.getBoundingClientRect().left,
    metaLead: (Number.parseFloat(getComputedStyle(crumbs).columnGap) || 0) + META_MARGIN_PX,
    metaWidth: metaNaturalWidth(meta),
    rowGap: Number.parseFloat(rowStyle.columnGap) || 0,
    others: [...row.children].filter((child) => child !== crumbs).map((child) => Math.max(child.getBoundingClientRect().width, child.scrollWidth)),
    paddingRight: Number.parseFloat(rowStyle.paddingRight) || 0,
    rowWidth: row.clientWidth,
  });
}

/** Where the meta stands: on the row, or under the bar on the row's gutter and this tall. */
interface MetaPlace {
  below: boolean;
  left: number;
  right: number;
  height: number;
}

const ON_ROW: MetaPlace = { below: false, left: 0, right: 0, height: 0 };

function measureMetaPlace(row: HTMLElement | null, meta: HTMLElement | null): MetaPlace | null {
  const below = metaGoesBelow(row, meta);
  if (below === null || !row || !meta) return null;
  if (!below) return ON_ROW;
  // The row's padding, whatever frame or caller set it, so the line keeps the title's gutter.
  const rowStyle = getComputedStyle(row);
  return {
    below,
    left: Number.parseFloat(rowStyle.paddingLeft) || 0,
    right: Number.parseFloat(rowStyle.paddingRight) || 0,
    height: meta.getBoundingClientRect().height,
  };
}

function settleMetaPlace(
  rowRef: RefObject<HTMLDivElement | null>,
  metaRef: RefObject<HTMLDivElement | null>,
  setPlace: (update: (current: MetaPlace) => MetaPlace) => void,
) {
  const next = measureMetaPlace(rowRef.current, metaRef.current);
  if (next) setPlace((current) => (samePlace(current, next) ? current : next));
}

const samePlace = (a: MetaPlace, b: MetaPlace) => a.below === b.below && a.left === b.left && a.right === b.right && Math.abs(a.height - b.height) < 0.5;

/**
 * Where the meta stands: measured before paint, after every render (a count or an action may
 * arrive), and whenever the row, a child of it or the meta changes size, rendered at once from the
 * observer too, so no frame shows the row overflowing. Without layout (a test's document) it stays
 * on the row.
 */
function useMetaPlace(rowRef: RefObject<HTMLDivElement | null>, metaRef: RefObject<HTMLDivElement | null>, hasMeta: boolean): MetaPlace {
  const [place, setPlace] = useState<MetaPlace>(ON_ROW);
  const measurable = hasMeta && typeof ResizeObserver !== 'undefined';
  // After every render, settling at once: the answer does not depend on where the meta stands.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (measurable) settleMetaPlace(rowRef, metaRef, setPlace);
  });
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!measurable || !row) return;
    const observer = new ResizeObserver(() => flushSync(() => settleMetaPlace(rowRef, metaRef, setPlace)));
    observer.observe(row);
    for (const child of row.children) observer.observe(child);
    if (metaRef.current) observer.observe(metaRef.current);
    return () => observer.disconnect();
  }, [rowRef, metaRef, measurable]);
  return hasMeta ? place : ON_ROW;
}
