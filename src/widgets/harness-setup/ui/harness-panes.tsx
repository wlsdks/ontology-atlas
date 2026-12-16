import { useLayoutEffect, useRef, useState, type ComponentPropsWithRef, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

/**
 * A Harness tab's body from a 1040px window: a list pane and an inspector docked to the right edge,
 * both the full height under the toolbar, each scrolling on its own, so neither ends where its
 * content happens to end. Under 1040 they stack in the tab panel, which scrolls as one page.
 */
const PANES =
  'flex min-h-0 flex-1 flex-col gap-6 min-[1040px]:grid min-[1040px]:grid-rows-[minmax(0,1fr)] min-[1040px]:gap-0' as const;

const COLUMNS = {
  /** Nothing to inspect: the list pane alone, still scrolling under the toolbar. */
  single: 'min-[1040px]:grid-cols-[minmax(0,1fr)]',
  /** The list is the work and the inspector its evidence. */
  inspector: 'min-[1040px]:grid-cols-[minmax(0,1fr)_var(--harness-inspector-w)]',
  /** The right pane holds the reading (Conflicts: both sides' lines), so the list takes the narrow track. */
  reading: 'min-[1040px]:grid-cols-[var(--harness-inspector-w)_minmax(0,1fr)]',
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
  'relative flex min-w-0 flex-col gap-5 *:shrink-0 min-[1040px]:min-h-0 min-[1040px]:overflow-y-auto min-[1040px]:pt-6 min-[1040px]:pr-8 min-[1040px]:pb-[var(--page-bottom-breath)] min-[1040px]:pl-[max(2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]' as const;

/** Under 1040 a card after the list; from 1040 a pane docked edge to edge, ruled off from the list. */
const INSPECTOR =
  'flex min-w-0 flex-col overflow-hidden rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] min-[1040px]:min-h-0 min-[1040px]:rounded-none min-[1040px]:border-0 min-[1040px]:border-l min-[1040px]:border-[color:var(--color-divider)]' as const;

/**
 * The tab panel's classes while it holds `HarnessPanes`. Under 1040 it is the page's scroller with
 * the page gutter (2.5rem there, as `HARNESS_GUTTER_X` resolves below a 1600px container); from
 * 1040 it hands scrolling and inset to the panes. Every inset sits behind a `max-` variant, since
 * breakpoint variants of one property do not order reliably against each other.
 */
export const HARNESS_PANES_HOST =
  'flex flex-col max-[1039px]:px-5 md:max-[1039px]:px-10 max-[1039px]:pt-6 max-lg:pb-[calc(var(--topology-mobile-bottom-tab-reserve)+var(--page-bottom-breath))] lg:max-[1039px]:pb-[var(--page-bottom-breath)] min-[1040px]:overflow-hidden' as const;

export function HarnessPanes({
  columns = 'inspector',
  className,
  children,
  ...rest
}: { columns?: keyof typeof COLUMNS; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div data-harness-panes={columns} className={cn(PANES, COLUMNS[columns], className)} {...rest}>
      {children}
    </div>
  );
}

export function HarnessListPane({ className, children, ...rest }: ComponentPropsWithRef<'div'>) {
  return (
    <div data-harness-pane="list" className={cn(LIST_PANE, className)} {...rest}>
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
        style={edgeMask(edges)}
        className={cn(
          'flex min-h-0 flex-1 flex-col px-6 py-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] min-[1040px]:overflow-y-auto',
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

type Edges = 'top' | 'bottom' | 'both' | null;

/** Scrollers paint no bar on macOS, so a fade says which edge hides more. */
function edgeMask(edges: Edges): CSSProperties | undefined {
  const fade = 'var(--tabbar-edge-fade)';
  const mask =
    edges === 'both' ? `linear-gradient(to bottom, transparent 0, black ${fade}, black calc(100% - ${fade}), transparent 100%)`
    : edges === 'bottom' ? `linear-gradient(to bottom, black calc(100% - ${fade}), transparent 100%)`
    : edges === 'top' ? `linear-gradient(to bottom, transparent 0, black ${fade})`
    : null;
  return mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined;
}

/** Which edges of `ref` hide content, rechecked on scroll and when it or a child resizes. */
function useScrollEdges(ref: { current: HTMLElement | null }): Edges {
  const [edges, setEdges] = useState<Edges>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const check = () => {
      const top = element.scrollTop > 1;
      const bottom = element.scrollTop + element.clientHeight < element.scrollHeight - 1;
      setEdges(top && bottom ? 'both' : top ? 'top' : bottom ? 'bottom' : null);
    };
    const resize = new ResizeObserver(check);
    const observeChildren = () => {
      resize.disconnect();
      resize.observe(element);
      for (const child of element.children) resize.observe(child);
      check();
    };
    const mutation = new MutationObserver(observeChildren);
    mutation.observe(element, { childList: true });
    element.addEventListener('scroll', check, { passive: true });
    observeChildren();
    return () => {
      element.removeEventListener('scroll', check);
      resize.disconnect();
      mutation.disconnect();
    };
  }, [ref]);
  return edges;
}
