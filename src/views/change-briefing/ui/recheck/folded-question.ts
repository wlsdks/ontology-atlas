/**
 * One question on a page under the fold line, in one column of the same nodes: the claim, the code, the
 * commits, and the answers standing on the page's foot. The two wrappers of the wide layout are
 * `contents` there, so `order` sorts what they hold.
 */
export const FOLDED_QUESTION = {
  column: '@max-fold/page:relative @max-fold/page:gap-0',
  /** At the right end of the question's first line. */
  position: '@max-fold/page:absolute @max-fold/page:-top-0.5 @max-fold/page:right-0 @max-fold/page:mb-0 @max-fold/page:h-7 @max-fold/page:gap-2',
  code: '@max-fold/page:order-1 @max-fold/page:mb-5',
  changed: '@max-fold/page:order-2 @max-fold/page:mt-0 @max-fold/page:mb-5 @max-fold/page:grid-cols-1 @max-fold/page:gap-y-3',
  /** The section's own gap, 4 px over the question's. */
  after: 'mt-1 @max-fold/page:order-2 @max-fold/page:mt-0 @max-fold/page:mb-5',
  /** Out to the page's edges over the page's own 40 px gutter. */
  answers:
    '@max-fold/page:sticky @max-fold/page:bottom-0 @max-fold/page:z-10 @max-fold/page:order-3 @max-fold/page:-mx-10 @max-fold/page:mt-auto @max-fold/page:grid @max-fold/page:auto-cols-fr @max-fold/page:grid-flow-col @max-fold/page:gap-3 @max-fold/page:space-y-0 @max-fold/page:border-t @max-fold/page:border-[color:var(--color-divider)] @max-fold/page:bg-[color:var(--color-canvas)] @max-fold/page:px-10 @max-fold/page:pt-3 @max-fold/page:pb-3.5',
  /** What an answer opens rises from the bar's own top line and covers the code, never the answers. */
  opened:
    '@max-fold/page:absolute @max-fold/page:inset-x-0 @max-fold/page:bottom-[calc(100%+1px)] @max-fold/page:m-0 @max-fold/page:max-h-[40dvh] @max-fold/page:overflow-y-auto @max-fold/page:border-t @max-fold/page:border-[color:var(--color-divider)] @max-fold/page:bg-[color:var(--color-canvas)] @max-fold/page:px-10 @max-fold/page:pt-4 @max-fold/page:pb-3.5',
} as const;

/** One thing stands open over the bar at a time: each gives way to those before it. */
export const YIELDS = {
  name: '@max-fold/page:group-has-[[data-opened=fix]]/answers:hidden',
  hold: '@max-fold/page:group-has-[[data-opened=fix]]/answers:hidden',
  receipts: '@max-fold/page:group-has-[[data-opened=name]]/answers:hidden @max-fold/page:group-has-[[data-opened=hold]]/answers:hidden',
  tidied: '@max-fold/page:group-has-[[data-opened]]/answers:hidden',
} as const;

/** The caption an answer keeps under it on the narrow page, where what it opened stands above the bar. */
export const FOLDED_ONLY = 'hidden @max-fold/page:block';
export const FOLDED_AWAY = '@max-fold/page:hidden';
