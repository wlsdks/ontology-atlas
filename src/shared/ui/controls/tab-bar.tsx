import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { ChevronDown, X } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '../tokens/icon-size';
import { useSlidingIndicator } from '@/shared/motion/use-sliding-indicator';

/** The raised surface of the chosen tab in the title bar's well. */
const WELL_SELECTED_SURFACE =
  "bg-[color:var(--color-elevated)] shadow-[inset_0_0_0_1px_var(--color-border-soft),inset_0_1px_0_var(--color-overlay-3)]";

export interface TabBarItem {
  key: string;
  label: string;
  testId?: string;
  /** The whole label on hover, for one a person named: the title bar cuts a long one. */
  title?: string;
  count?: string | number;
  /** Names the count's unit through `title` only, so it costs no ink. */
  countTitle?: string;
  /**
   * `accent` sets the count in an indigo pill, for the one tab where a decision waits; the
   * default reads as reference. A strip holds at most one accent count, or none stands out.
   */
  countTone?: 'neutral' | 'accent';
  /** A warning-ink dot after the label and count: this tab holds something to fix. Silent; say it in `ariaLabel`. */
  warning?: boolean;
  /**
   * The tab's whole accessible name, when the count needs words (`Guardrails, 12 items, 1 to
   * fix`); without it the name is `{label}, {count}`.
   */
  ariaLabel?: string;
  /** Lets the tab be closed, by its cross or by Delete while it has the focus. `label` names the act. */
  close?: { label: string; onClose: () => void };
  /** Drawn before and after the name; `ariaLabel` says what they mean. For the pane placement. */
  lead?: ReactNode;
  trail?: ReactNode;
  /**
   * Acts on what the tab names: while it is the tab shown, a chevron stands after its name and
   * `onReselect` opens the surface `id`, which the caller renders beside the strip. For the toolbar
   * placement. Every tab that would have one gives it, so that no tab moves when another is shown.
   */
  menu?: { open: boolean; id: string };
}

/**
 * Section tabs. Presentational: `onSelect` is the only integration point, so the caller owns how the
 * active tab is stored.
 */
export function TabBar({
  items,
  activeKey,
  onSelect,
  onReselect,
  ariaLabel,
  idPrefix = 'insights',
  testId,
  placement = 'default',
  orientation = 'horizontal',
  size = 'default',
}: {
  items: readonly TabBarItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  /** A press on the tab already shown, by pointer or Enter/Space; arrow keys never call it. */
  onReselect?: (key: string) => void;
  ariaLabel: string;
  /**
   * Prefix for `id` and `aria-controls`. The consumer must render its panel
   * with `id={`${idPrefix}-tabpanel-${key}`}`, `role="tabpanel"` and a
   * matching `aria-labelledby`, or `aria-controls` points nowhere (WCAG 4.1.2).
   */
  idPrefix?: string;
  testId?: string;
  /**
   * `toolbar` is a page's views, in its title bar (`PageHeaderBar`) or the row under it: one recessed
   * well, `--control-h-md` tall with clear air above and below in the 44px bar, and one sliding raised
   * thumb under the tab shown.
   * `pane` sets it in a panel's own low head: plain names, a hairline under the one shown, no sliding.
   */
  placement?: 'default' | 'header' | 'toolbar' | 'pane';
  /**
   * Stacks the tabs as a column: Up/Down move focus, and the selected tab takes the whole
   * surface, because a selection stripe is a Don't (`docs/DESIGN-SYSTEM.md`).
   */
  orientation?: 'horizontal' | 'vertical';
  /**
   * `reading` sets each label at `text-body-lg` on a 44px touch-height row, for tabs whose labels
   * are sentences someone reads (a page's questions), not short view names. Vertical only.
   */
  size?: 'default' | 'reading';
}) {
  const vertical = orientation === 'vertical';
  const reading = size === 'reading' && vertical;
  const toolbar = placement === 'toolbar' && !vertical;
  const pane = placement === 'pane' && !vertical;
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocusKey = useRef<string | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const { containerRef, itemRef, indicatorStyle, placed, animated } = useSlidingIndicator(
    activeKey,
    vertical ? 'surface-y' : toolbar ? 'surface-x' : 'underline-x',
  );
  const attachStrip = useCallback(
    (element: HTMLDivElement | null) => {
      stripRef.current = element;
      containerRef(element);
    },
    [containerRef],
  );
  const [edgeOverflow, setEdgeOverflow] = useState({ left: false, right: false });

  const recomputeEdges = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const maxScroll = strip.scrollWidth - strip.clientWidth;
    const left = strip.scrollLeft > 1;
    const right = strip.scrollLeft < maxScroll - 1;
    setEdgeOverflow((previous) =>
      previous.left === left && previous.right === right ? previous : { left, right },
    );
  }, []);

  /*
   * A `scrollIntoView({inline:'nearest'})` can stop half-way when the width changes in the same
   * frame, so after layout `scrollLeft` is set directly. Reduced motion is honoured here
   * because a JS scroll is not a CSS transition.
   */
  const scrollActiveIntoView = useCallback(
    (behavior: ScrollBehavior) => {
      const strip = stripRef.current;
      const tab = tabRefs.current.get(activeKey);
      if (!strip || !tab) return;
      const tabRect = tab.getBoundingClientRect();
      const stripRect = strip.getBoundingClientRect();
      // A chevron at the tab's end stays clear of the fade that stands over the strip's hidden part.
      const order = [...strip.querySelectorAll('[role=tab]')];
      const fade = tab.hasAttribute('aria-haspopup') ? Number.parseFloat(getComputedStyle(strip).getPropertyValue('--tabbar-edge-fade')) || 0 : 0;
      const left = tabRect.left - stripRect.left + strip.scrollLeft - (tab === order[0] ? 0 : fade);
      const right = tabRect.right - stripRect.left + strip.scrollLeft + (tab === order.at(-1) ? 0 : fade);
      let target = strip.scrollLeft;
      if (right > strip.scrollLeft + strip.clientWidth) target = right - strip.clientWidth;
      if (left < target) target = left;
      if (target !== strip.scrollLeft) strip.scrollTo({ left: target, behavior });
    },
    [activeKey],
  );

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    recomputeEdges();
    strip.addEventListener('scroll', recomputeEdges, { passive: true });
    const onResize = () => {
      recomputeEdges();
      scrollActiveIntoView('auto');
    };
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    resizeObserver?.observe(strip);
    return () => {
      strip.removeEventListener('scroll', recomputeEdges);
      resizeObserver?.disconnect();
    };
  }, [recomputeEdges, scrollActiveIntoView, items.length]);

  /* The thumb counts in `scrollWidth`, and a strip that narrowed was measured with the old one still in it. */
  useEffect(() => {
    recomputeEdges();
  }, [recomputeEdges, indicatorStyle]);

  /* Measured once the committed tabs have their layout, before the frame paints. */
  useLayoutEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    scrollActiveIntoView(reduced ? 'auto' : 'smooth');
  }, [scrollActiveIntoView, items.length]);

  /* Focus follows a keyboard activation, or the next arrow press lands on an unrelated tab. */
  useEffect(() => {
    if (pendingFocusKey.current !== activeKey) return;
    tabRefs.current.get(activeKey)?.focus();
    pendingFocusKey.current = null;
  }, [activeKey]);

  const activateTab = (key: string) => {
    tabRefs.current.get(key)?.focus();
    if (key === activeKey) {
      pendingFocusKey.current = null;
      return;
    }
    pendingFocusKey.current = key;
    onSelect(key);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | null = null;

    const forward = vertical ? 'ArrowDown' : 'ArrowRight';
    const backward = vertical ? 'ArrowUp' : 'ArrowLeft';
    switch (event.key) {
      case forward:
        nextIndex = (currentIndex + 1) % items.length;
        break;
      case backward:
        nextIndex = (currentIndex - 1 + items.length) % items.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = items.length - 1;
        break;
      case 'Delete':
      case 'Backspace':
        items[currentIndex]?.close?.onClose();
        return;
      default:
        return;
    }

    event.preventDefault();
    const nextItem = items[nextIndex];
    if (nextItem) activateTab(nextItem.key);
  };

  const fade = 'var(--tabbar-edge-fade)';
  /* An address can show a view that has no tab; the first tab then takes the strip's one tab stop. */
  const tabStopKey = items.some((item) => item.key === activeKey) ? activeKey : items[0]?.key;
  const maskImage = vertical
    ? undefined
    : edgeOverflow.left && edgeOverflow.right
      ? `linear-gradient(to right, transparent 0, black ${fade}, black calc(100% - ${fade}), transparent 100%)`
      : edgeOverflow.right
        ? `linear-gradient(to right, black calc(100% - ${fade}), transparent 100%)`
        : edgeOverflow.left
          ? `linear-gradient(to right, transparent 0, black ${fade})`
          : undefined;

  return (
    <div
      ref={attachStrip}
      data-testid={testId}
      /* Where the thumb animates, it still reaches past the narrower strip until its transition ends. */
      onTransitionEnd={recomputeEdges}
      role="tablist"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-label={ariaLabel}
      /*
       * Declares a deliberate horizontal strip, which `responsive-overflow-audit` exempts from
       * the "nothing past the viewport" rule.
       */
      data-scroll-x={vertical ? undefined : 'true'}
      data-edge-overflow={
        vertical
          ? undefined
          : edgeOverflow.left && edgeOverflow.right
          ? 'both'
          : edgeOverflow.right
            ? 'right'
            : edgeOverflow.left
              ? 'left'
              : undefined
      }
      /*
       * `isolate`: WebKit reads an underline's one stretched pixel as reaching across the whole
       * pane, and over a canvas that sizes the layer the strip is painted in: 25.7 MB for the map's
       * INDEX instead of 5.9.
       */
      className={
        vertical
          ? "relative flex flex-col gap-0.5"
          : toolbar
            ? "relative isolate inline-flex max-w-full gap-0.5 overflow-x-auto [scrollbar-width:none] rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-[3px]"
            : pane
            ? "relative isolate flex h-full items-stretch overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
            : placement === 'header'
            ? "relative isolate flex h-full items-end gap-3 overflow-x-auto overflow-y-hidden"
            : "relative isolate -ml-3 flex gap-3 overflow-x-auto border-b border-[color:var(--color-divider)]"
      }
      style={maskImage ? { maskImage, WebkitMaskImage: maskImage } : undefined}
    >
      {placed && !pane ? (
        <span
          aria-hidden
          data-selection-indicator={vertical ? 'surface-y' : toolbar ? 'surface-x' : 'underline-x'}
          data-animated={animated ? 'true' : 'false'}
          className={
            vertical
              ? "motion-indicator rounded-card bg-[color:var(--color-indigo-a14)] shadow-[inset_0_0_0_1px_var(--color-indigo-line-a22)]"
              : toolbar
                ? `motion-indicator rounded-chip ${WELL_SELECTED_SURFACE}`
                : "motion-indicator h-[length:var(--tabbar-underline)] bg-[color:var(--color-indigo-accent)]"
          }
          style={indicatorStyle}
        />
      ) : null}
      {items.map((item, index) => {
        const active = item.key === activeKey;
        const selfPainted = active && !placed;
        return (
          <button
            key={item.key}
            data-testid={item.testId}
            ref={(element) => {
              if (element) tabRefs.current.set(item.key, element);
              else tabRefs.current.delete(item.key);
              itemRef(item.key)(element);
            }}
            type="button"
            // eslint-disable-next-line no-restricted-syntax -- TabBar is the tab primitive and owns the arrow keys
            role="tab"
            aria-selected={active}
            aria-controls={`${idPrefix}-tabpanel-${item.key}${active && item.menu?.open ? ` ${item.menu.id}` : ''}`}
            aria-haspopup={active && item.menu ? 'menu' : undefined}
            aria-expanded={active ? item.menu?.open : undefined}
            id={`${idPrefix}-tab-${item.key}`}
            tabIndex={item.key === tabStopKey ? 0 : -1}
            /*
             * The name is stated, because the label and count spans concatenate with no
             * separator (`Connectors0`). `countTitle` still carries the unit through `title`.
             */
            aria-label={item.ariaLabel ?? (item.count === undefined ? undefined : `${item.label}, ${item.count}`)}
            title={item.title ?? (item.count !== undefined ? item.countTitle : undefined)}
            aria-keyshortcuts={item.close ? 'Delete' : undefined}
            onClick={(event) => {
              if (item.close && (event.target as Element).closest('[data-tab-close]')) return item.close.onClose();
              // The second half of a double click on a tab that was not shown opens no menu.
              if (item.key === activeKey && !(item.menu && event.detail > 1)) onReselect?.(item.key);
              activateTab(item.key);
            }}
            onKeyDown={(event) => handleKeyDown(event, index)}
            /*
             * The `shrink-0 whitespace-nowrap` classes stop a flex child in an `overflow-x-auto` row
             * from wrapping. Heights are minimums so zoomed text grows the tab; the touch-floor
             * classes (`app/globals.css`) are real min-heights, so tabs never share phantom targets.
             */
            className={
              toolbar
                ? `relative inline-flex min-h-[calc(var(--control-h-md)-8px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-chip bg-transparent ${item.menu ? 'pr-6 pl-2.75' : 'px-2.75'} group/tab font-[var(--font-weight-emphasis)] transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] ` +
                  (selfPainted
                    ? "bg-[color:var(--color-elevated)] text-[color:var(--color-text-primary)]"
                    : active
                      ? "text-[color:var(--color-text-primary)]"
                      : "text-[color:var(--color-text-tertiary)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]")
                : pane
                ? `relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap bg-transparent pl-2.5 ${item.close ? 'pr-4.5' : 'pr-2.5'} group/tab transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] ` +
                  (active && items.length > 1
                    ? "text-[color:var(--color-text-primary)] shadow-[inset_0_-1px_0_var(--color-text-primary)]"
                    : "text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]")
                : vertical
                ? "relative inline-flex w-full items-center gap-2 rounded-card text-left transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] " +
                  (reading ? "min-h-[var(--touch-target-min)] px-4 py-2.5 " : "min-h-[var(--control-h-lg)] px-3 ") +
                  (selfPainted
                    ? "bg-[color:var(--color-indigo-a14)] font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--color-indigo-line-a22)]"
                    : active
                    ? "bg-transparent font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
                    : "bg-transparent font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-primary)]")
                :
              "relative -mb-px inline-flex min-h-[var(--control-h-lg)] shrink-0 items-center gap-2 whitespace-nowrap border-b-[length:var(--tabbar-underline)] bg-transparent px-3 font-[var(--font-weight-emphasis)] transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] " +
              (selfPainted
                ? "border-b-[color:var(--color-indigo-accent)] font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
                : active
                ? "border-transparent font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
                : "border-transparent text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-primary)]")
            }
          >
            {/*
              * Both halves are real boxes with explicit leading, so the sans label and mono
              * count stay aligned whichever script a tab holds.
              */}
            {item.lead}
            <span className={toolbar ? 'max-w-50 truncate text-body leading-body' : reading ? 'text-body-lg leading-body-lg' : 'text-body leading-body'}>{item.label}</span>
            {item.trail}
            {item.count !== undefined ? ' ' : null}
            {item.count !== undefined ? (
              // The number is already in the `aria-label`; hiding it here stops a second
              // reading.
              <span
                aria-hidden
                data-tone={item.countTone === 'accent' ? 'accent' : undefined}
                className={
                  "font-mono text-label leading-label font-[var(--font-weight-emphasis)] tracking-[var(--tracking-label)] tabular-nums " +
                  (item.countTone === 'accent'
                    ? "rounded-full bg-[color:var(--color-indigo-a14)] px-1.5 text-[color:var(--color-indigo-text-strong)] shadow-[inset_0_0_0_1px_var(--color-indigo-line-a22)]"
                    : toolbar
                      ? "text-[color:var(--color-text-quaternary)]"
                      : "text-[color:var(--color-text-secondary)]")
                }
              >
                {item.count}
              </span>
            ) : null}
            {item.warning ? (
              <span
                aria-hidden
                data-tab-warning
                className="size-1.5 shrink-0 rounded-full bg-[color:var(--color-status-warning)]"
              />
            ) : null}
            {active && item.menu ? (
              <ChevronDown
                aria-hidden
                data-tab-menu
                size={ICON_SIZE.sm}
                className={`absolute top-1/2 right-1.5 -translate-y-1/2 transition-colors ${item.menu.open ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)] group-hover/tab:text-[color:var(--color-text-primary)] group-focus-visible/tab:text-[color:var(--color-text-primary)]'}`}
              />
            ) : null}
            {item.close ? (
              // Hidden from the reader: a tab holds no second control there, and Delete does the same.
              <span
                aria-hidden
                data-tab-close
                title={item.close.label}
                className={cn(
                  'grid place-items-center rounded-chip text-[color:var(--color-text-tertiary)] hover:bg-[color:var(--color-overlay-3)] hover:text-[color:var(--color-text-primary)]',
                  pane ? 'absolute right-0.5 top-1/2 size-4 -translate-y-1/2 opacity-0 group-hover/tab:opacity-100 group-focus-visible/tab:opacity-100' : '-mr-1.5 ml-1 size-5 self-center',
                )}
              >
                <X size={ICON_SIZE.sm} />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
