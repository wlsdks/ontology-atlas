import { useRef, type ComponentPropsWithRef, type HTMLAttributes, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import type { FoldedList } from '@/shared/lib/navigation/use-folded-list';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';

/**
 * A Harness tab's body: a list pane and an inspector docked to the right edge, both the full height
 * under the toolbar, each scrolling on its own, so neither ends where its content happens to end.
 * On a page narrower than the fold line one of the two stands, as its `list` says.
 */
const PANES =
  'min-h-0 flex-1 flex-col grid grid-rows-[minmax(0,1fr)] gap-0' as const;

const COLUMNS = {
  /** Nothing to inspect: the list pane alone, still scrolling under the toolbar. */
  single: 'grid-cols-[minmax(0,1fr)]',
  /** The list is the work and the inspector its evidence. */
  inspector: 'grid-cols-[minmax(0,1fr)_var(--harness-inspector-w)]',
  /**
   * A file is opened from the list: the list stops at 840px, where a row's name and its size still read as
   * one line, and the file takes the rest, at least two fifths, with its prose at a readable width.
   */
  opened: 'grid-cols-[minmax(0,52.5rem)_minmax(40%,1fr)] [&_[data-inspector-body]_:is(p,dl,ul)]:max-w-[40rem]',
  /** The opened folder's own few files, read as documents: a narrow list, and the sheet the rest. */
  own: 'grid-cols-[clamp(22.5rem,30%,31.5rem)_minmax(0,1fr)]',
  /** The right pane holds the reading (Conflicts: both sides' lines), so the list takes the narrow track. */
  reading: 'grid-cols-[var(--harness-inspector-w)_minmax(0,1fr)]',
} as const;

/** What brings the inspector on a narrow page: a row, or a press of the list that leads to one. */
export const HARNESS_ROWS = '[data-harness-pane=list] :is([data-option-key], [data-shows-row])';

const FOLDS = {
  list: '@max-fold/page:grid-cols-1 @max-fold/page:[&>[data-harness-pane=inspector]]:hidden',
  inspector: '@max-fold/page:grid-cols-1 @max-fold/page:[&>[data-harness-pane=list]]:hidden @max-fold/page:[&>[data-harness-pane=inspector]]:border-l-0',
} as const;

/**
 * The list pane's own inset once it scrolls at the window's edge: the left is the title bar's gutter
 * (`HARNESS_GUTTER_X` at `md`), so the body's first line starts under the folder name.
 */
/* Its children keep their height (`shrink-0`): in a column that scrolls, a clipped child would
   otherwise shrink to fit the pane instead of scrolling with it. `relative` keeps a row's visually
   hidden words, which are absolutely placed, inside the pane that scrolls: without it they stretch
   the tab panel, and whatever brings a row into view scrolls the inspector's head off the window. */
const LIST_PANE =
  'relative flex min-w-0 flex-col gap-5 *:shrink-0 min-h-0 overflow-y-auto pt-6 pr-8 @max-fold/page:pr-10 pb-[var(--page-bottom-breath)] pl-[max(2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]' as const;

/** Under 1040 a card after the list; from 1040 a pane docked edge to edge, ruled off from the list. */
const INSPECTOR =
  'flex min-w-0 flex-col overflow-hidden bg-[color:var(--color-panel)] min-h-0 rounded-none border-0 border-l border-[color:var(--color-divider)]' as const;

/**
 * The tab panel's classes while it holds `HarnessPanes`. Under 1040 it is the page's scroller with
 * the page gutter (2.5rem there, as `HARNESS_GUTTER_X` resolves below a 1600px container); from
 * 1040 it hands scrolling and inset to the panes. Every inset sits behind a `max-` variant, since
 * breakpoint variants of one property do not order reliably against each other.
 */
export const HARNESS_PANES_HOST =
  'flex flex-col overflow-hidden' as const;

export function HarnessPanes({
  columns = 'inspector',
  list,
  className,
  children,
  ...rest
}: { columns?: keyof typeof COLUMNS; /** Which of the two a narrow page shows; without it they never fold. */ list?: FoldedList; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div data-harness-panes={columns} className={cn(PANES, COLUMNS[columns], list && columns !== 'single' && FOLDS[list.isShown ? 'list' : 'inspector'], className)} onClickCapture={list?.onClickCapture} {...rest}>
      {children}
    </div>
  );
}

/** `scrollKey` names the list and its repository, so a person who leaves Harness finds it where they left it. */
export function HarnessListPane({ className, children, scrollKey = null, ref, ...rest }: ComponentPropsWithRef<'div'> & { scrollKey?: string | null }) {
  const scroll = useKeptScroll(scrollKey, ref);
  return (
    <div ref={scroll} data-harness-pane="list" className={cn(LIST_PANE, className)} {...rest}>
      {children}
    </div>
  );
}

export function HarnessInspector({ className, children, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <aside data-harness-pane="inspector" className={cn(INSPECTOR, className)} {...rest}>
      {children}
    </aside>
  );
}

/**
 * The inspector's three rows: a head that stays, a body that scrolls, and a foot pinned to the
 * bottom with the decision. Outside a docked inspector (a card under 1040, a dialog) the rows simply
 * stack. `bodyClassName` spaces the body's own children.
 */
export function InspectorLayout({
  head,
  foot,
  bodyClassName = 'gap-4',
  className,
  children,
  ...rest
}: {
  head?: ReactNode;
  foot?: ReactNode;
  bodyClassName?: string;
  children: ReactNode;
} & HTMLAttributes<HTMLDivElement>) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(bodyRef);
  return (
    <div data-inspector-layout="" className={cn('flex min-h-0 flex-1 flex-col', className)} {...rest}>
      {head ? (
        <div data-inspector-head="" className="shrink-0 border-b border-[color:var(--color-divider)] px-6 pt-4.5 pb-4">
          {head}
        </div>
      ) : null}
      <div
        ref={bodyRef}
        data-inspector-body=""
        data-edge-overflow={edges ?? undefined}
        /* A body that scrolls holds focus, so the keyboard can scroll text with no control in it. */
        tabIndex={edges ? 0 : undefined}
        style={scrollEdgeMask(edges)}
        className={cn(
          'flex min-h-0 flex-1 flex-col px-6 py-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] overflow-y-auto',
          bodyClassName,
        )}
      >
        {children}
      </div>
      {foot ? (
        <div data-inspector-foot="" className="shrink-0 border-t border-[color:var(--color-divider)] px-6 pt-3.5 pb-4">
          {foot}
        </div>
      ) : null}
    </div>
  );
}
