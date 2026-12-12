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
 * under that one column with the right one after the left. The right column is sticky at
 * `--harness-aside-top`, which `useStickyAside` keeps at 0 while the column fits the window and
 * at the window's height minus the column's otherwise, so a tall column scrolls with the page
 * until its bottom is in view and then stays. No column scrolls on its own, and nothing animates.
 */
export const HARNESS_COLUMNS =
  'group/harness-columns grid items-start gap-x-8 gap-y-6 min-[1040px]:grid-cols-[minmax(0,1fr)_22.5rem] min-[1040px]:[&>:last-child]:sticky min-[1040px]:[&>:last-child]:top-[var(--harness-aside-top,0px)]' as const;

/** Each `HARNESS_COLUMNS` right column. */
const ASIDE_SELECTOR = '.group\\/harness-columns > :last-child';

/**
 * Sets each right column's sticky offset under `scroller`: `min(0, room - height)`, where room is
 * the scroller's visible height inside its padding. A column taller than the room is marked
 * `data-overflows`. Rechecked when the scroller or a column resizes, or the columns change; at
 * most once a frame.
 */
export function useStickyAside(scroller: HTMLElement | null) {
  useLayoutEffect(() => {
    if (!scroller) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const style = getComputedStyle(scroller);
      const room = scroller.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      for (const aside of scroller.querySelectorAll<HTMLElement>(ASIDE_SELECTOR)) {
        resize.observe(aside);
        const over = aside.offsetHeight - room;
        aside.toggleAttribute('data-overflows', over > 0);
        aside.style.setProperty('--harness-aside-top', `${over > 0 ? -over : 0}px`);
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
