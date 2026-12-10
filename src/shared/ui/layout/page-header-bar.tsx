import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

import { cn } from '@/shared/lib/cn';

import { useFolderCrumb } from './folder-crumb';
import { metaFitsInline } from './page-header-meta-fit';

/** The Harness shell pays the 1600px column cap as a gutter, measured against its own `@container/harness`. */
export const HARNESS_GUTTER_X =
  'px-5 md:px-[max(2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]' as const;

/**
 * `page` pays `PAGE_FRAME`'s column cap as a gutter, so the title starts at one x on every destination
 * and the divider meets both edges; a narrower body centres beneath it.
 */
export const PAGE_HEADER_FRAMES = {
  harness: HARNESS_GUTTER_X,
  /** Harness › Setup composes for the whole pane, so at 2000px and wider its stages and evidence share the width a cap would leave empty. */
  harnessFull: 'px-5 md:px-10',
  page: 'px-5 md:px-[max(2.5rem,calc((100%_-_var(--page-max))/2_+_2.5rem))]',
  /** Git's track draws two plates a glance apart, so its frame is `--git-page-max` wide. */
  git: 'px-5 md:px-[max(2.5rem,calc((100%_-_var(--git-page-max))/2_+_2.5rem))]',
} as const;

export type PageHeaderFrame = keyof typeof PAGE_HEADER_FRAMES;

/** The page's name at a UI step: the bar says where you are; it is not the page's headline. */
const BAR_TITLE =
  'text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' as const;

/**
 * The one title bar of a workbench page, `--app-title-bar-height` tall: the open folder's switcher
 * and the page's name read as a breadcrumb, a fact on their baseline, an optional segmented view
 * switcher, and the page's actions on the right. In the installed app a press on anything but a
 * control moves the window (`data-tauri-drag-region="deep"`). No lede lives here; it is the first
 * line of the body. Where the meta no longer fits on the row beside the rest at their natural
 * widths, it moves to a line directly under the bar: nothing is hidden and nothing shrinks.
 */
export function PageHeaderBar({
  frame,
  title,
  tabs,
  meta,
  actions,
  tabsTestId,
  titleClassName,
  titleAs: Title = 'h1',
  className,
}: {
  frame: PageHeaderFrame;
  title: string;
  tabs?: ReactNode;
  /** A live fact on the title's baseline, styled by the caller; it fades in when it arrives. */
  meta?: ReactNode;
  actions?: ReactNode;
  tabsTestId?: string;
  /** For a page whose tabs need the whole row at a narrow width, e.g. `max-md:sr-only`. */
  titleClassName?: string;
  /** `p` where the pane below already owns the page's one h1. */
  titleAs?: 'h1' | 'p';
  className?: string;
}) {
  const crumb = useFolderCrumb('bar');
  const rowRef = useRef<HTMLDivElement>(null);
  const metaRef = useRef<HTMLDivElement>(null);
  const below = useMetaBelow(rowRef, metaRef, Boolean(meta));
  const metaBox = (className: string) => (
    <div ref={metaRef} data-page-header-meta="" className={cn('motion-swap-in flex items-baseline', className)}>
      {meta}
    </div>
  );
  return (
    <>
      <TitleBarFrame className={className}>
        <div ref={rowRef} data-page-header-row className={cn('flex h-full items-center gap-5', PAGE_HEADER_FRAMES[frame])}>
          <div data-page-header-crumbs className="flex shrink-0 items-baseline gap-2">
            {crumb ? (
              <>
                <FolderCrumbSeat crumb={crumb} />
                <span aria-hidden className="text-body leading-body text-[color:var(--color-text-quaternary)] max-lg:hidden">/</span>
              </>
            ) : null}
            <Title data-page-title className={cn(BAR_TITLE, 'shrink-0 whitespace-nowrap', tabs && 'max-sm:sr-only', titleClassName)}>{title}</Title>
            {meta && !below ? metaBox('ml-1 shrink-0') : null}
          </div>
          {tabs ? (
            <div data-testid={tabsTestId} className="min-w-0">
              {tabs}
            </div>
          ) : null}
          {/*
            Alone beside the title, the actions are bounded by the row, so a child that declares
            `min-w-0` gives way inside it instead of past the edge. Beside tabs, the tabs give way.
          */}
          {actions ? <div className={cn('ml-auto flex items-center gap-2', tabs ? 'shrink-0' : 'min-w-0')}>{actions}</div> : null}
        </div>
      </TitleBarFrame>
      {meta && below ? (
        <div data-page-header-meta-line="" className={cn('flex shrink-0 items-baseline py-2', PAGE_HEADER_FRAMES[frame])}>
          {metaBox('min-w-0 max-w-full')}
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
  return <div className="-ml-2 flex max-lg:hidden">{crumb}</div>;
}

/** The inline meta's `ml-1`, which stands before it on the row only. */
const META_MARGIN_PX = 4;

/**
 * Whether the meta belongs under the bar, or `null` before the row and meta are laid out. The meta's
 * box is its natural width (a help popover it holds hidden would swell its scroll width); the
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
    metaWidth: meta.getBoundingClientRect().width,
    rowGap: Number.parseFloat(rowStyle.columnGap) || 0,
    others: [...row.children].filter((child) => child !== crumbs).map((child) => Math.max(child.getBoundingClientRect().width, child.scrollWidth)),
    paddingRight: Number.parseFloat(rowStyle.paddingRight) || 0,
    rowWidth: row.clientWidth,
  });
}

/**
 * Whether the meta stands under the bar: measured before paint, after every render (a count or an
 * action may arrive), and whenever the row, a child of it or the meta changes size. Without layout
 * (a test's document) it stays on the row.
 */
function useMetaBelow(rowRef: RefObject<HTMLDivElement | null>, metaRef: RefObject<HTMLDivElement | null>, hasMeta: boolean): boolean {
  const [below, setBelow] = useState(false);
  const measurable = hasMeta && typeof ResizeObserver !== 'undefined';
  // After every render, settling at once: the answer does not depend on where the meta stands.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!measurable) return;
    const next = metaGoesBelow(rowRef.current, metaRef.current);
    if (next !== null) setBelow(next);
  });
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!measurable || !row) return;
    const observer = new ResizeObserver(() => {
      const next = metaGoesBelow(rowRef.current, metaRef.current);
      if (next !== null) setBelow(next);
    });
    observer.observe(row);
    for (const child of row.children) observer.observe(child);
    // The meta is a new element each time it moves, so the subscription follows `below`.
    if (metaRef.current) observer.observe(metaRef.current);
    return () => observer.disconnect();
  }, [rowRef, metaRef, measurable, below]);
  return hasMeta && below;
}
