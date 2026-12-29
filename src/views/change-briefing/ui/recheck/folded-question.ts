/**
 * One question about code in a pane under 44rem, in one column of the same nodes: the question, the code, the
 * commits, the document, and the answers standing on the pane's foot. The two wrappers of the wide layout are
 * `contents` there, so `order` sorts what they hold. Only `CodeQuestion` names the container `code`, so
 * the same answers inside a document never fold.
 */
export const FOLDED_QUESTION = {
  column: '@max-[44rem]/code:relative @max-[44rem]/code:gap-0 @max-[44rem]/code:pb-0',
  /** What the wide layout sets side by side. */
  wrapper: '@max-[44rem]/code:contents',
  code: '@max-[44rem]/code:order-1 @max-[44rem]/code:mb-5',
  changed: '@max-[44rem]/code:order-2 @max-[44rem]/code:mt-0 @max-[44rem]/code:mb-5 @max-[44rem]/code:grid-cols-1 @max-[44rem]/code:gap-y-3',
  document: '@max-[44rem]/code:order-2 @max-[44rem]/code:-mr-6',
  /** Out to the pane's edges over its own 24 px gutter. Its presses stand in the room the pane keeps clear for it, so reaching one never scrolls. */
  answers:
    '@max-[44rem]/code:[&_:is(a,button,input)]:-scroll-mb-26 @max-[44rem]/code:sticky @max-[44rem]/code:bottom-0 @max-[44rem]/code:z-10 @max-[44rem]/code:order-3 @max-[44rem]/code:-mx-6 @max-[44rem]/code:mt-auto @max-[44rem]/code:grid @max-[44rem]/code:auto-cols-fr @max-[44rem]/code:grid-flow-col @max-[44rem]/code:gap-3 @max-[44rem]/code:space-y-0 @max-[44rem]/code:border-t @max-[44rem]/code:border-[color:var(--color-divider)] @max-[44rem]/code:bg-[color:var(--color-elevated)] @max-[44rem]/code:px-6 @max-[44rem]/code:pt-3 @max-[44rem]/code:pb-3.5',
  /** What an answer opens rises from the bar's own top line and covers the code, never the answers. */
  opened:
    '@max-[44rem]/code:absolute @max-[44rem]/code:inset-x-0 @max-[44rem]/code:bottom-[calc(100%+1px)] @max-[44rem]/code:m-0 @max-[44rem]/code:max-h-[40dvh] @max-[44rem]/code:overflow-y-auto @max-[44rem]/code:border-t @max-[44rem]/code:border-[color:var(--color-divider)] @max-[44rem]/code:bg-[color:var(--color-elevated)] @max-[44rem]/code:px-6 @max-[44rem]/code:pt-4 @max-[44rem]/code:pb-3.5',
} as const;

/** One thing stands open over the bar at a time: each gives way to those before it. */
export const YIELDS = {
  name: '@max-[44rem]/code:group-has-[[data-opened=fix]]/answers:hidden',
  hold: '@max-[44rem]/code:group-has-[[data-opened=fix]]/answers:hidden',
  receipts: '@max-[44rem]/code:group-has-[[data-opened=name]]/answers:hidden @max-[44rem]/code:group-has-[[data-opened=hold]]/answers:hidden',
  tidied: '@max-[44rem]/code:group-has-[[data-opened]]/answers:hidden',
} as const;

/** The caption an answer keeps under it on the narrow pane, where what it opened stands above the bar. */
export const FOLDED_ONLY = 'hidden @max-[44rem]/code:block';
export const FOLDED_AWAY = '@max-[44rem]/code:hidden';
