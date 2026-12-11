import { useLayoutEffect } from 'react';

/**
 * The Harness shell cannot box its content in `PAGE_FRAME`'s 1600px column (its header rule, tab
 * rail and panels meet the pane edges), so the cap is paid as a gutter that puts the
 * start line where `PAGE_FRAME` would. `cqw` resolves against `HARNESS_FRAME_CONTAINER`.
 */
export const HARNESS_FRAME_CONTAINER = '@container/harness' as const;

export { HARNESS_GUTTER_X } from '@/shared/ui/layout/page-header-bar';

/**
 * Every tab's body: from a 1040px window the work on the left and a 360px column on the right,
 * under that one column with the right one after the left. The right column sticks to the top of
 * the page scroller while it fits the window; `useStickyFit` marks one that does not
 * (`data-overflows`), which then scrolls with the page. No column scrolls on its own.
 */
export const HARNESS_COLUMNS =
  'group/harness-columns grid items-start gap-x-8 gap-y-6 min-[1040px]:grid-cols-[minmax(0,1fr)_22.5rem] min-[1040px]:[&>:last-child:not([data-overflows])]:sticky min-[1040px]:[&>:last-child]:top-0' as const;

/** Each `HARNESS_COLUMNS` right column. */
const ASIDE_SELECTOR = '.group\\/harness-columns > :last-child';

/**
 * Marks each right column under `scroller` that is taller than the scroller's visible height with
 * `data-overflows`, so it scrolls with the page instead of sticking with its end out of reach.
 * Rechecked when the scroller or a column resizes, or the columns change; at most once a frame.
 */
export function useStickyFit(scroller: HTMLElement | null) {
  useLayoutEffect(() => {
    if (!scroller) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const style = getComputedStyle(scroller);
      const room = scroller.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      for (const aside of scroller.querySelectorAll<HTMLElement>(ASIDE_SELECTOR)) {
        resize.observe(aside);
        aside.toggleAttribute('data-overflows', aside.offsetHeight > room);
      }
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(check);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(scroller);
    const mutation = new MutationObserver(schedule);
    mutation.observe(scroller, { childList: true, subtree: true });
    check();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
    };
  }, [scroller]);
}
