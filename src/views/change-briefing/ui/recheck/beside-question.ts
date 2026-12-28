/**
 * One question on a page of 80rem or more, in two columns of the same nodes: the claim, its evidence
 * and the answers under each other, and the code beside them, as tall as the page is. The wrappers of
 * the layout under it are `contents` here, so what they hold takes its own cell.
 */
export const BESIDE_QUESTION = {
  columns: '@min-[80rem]/page:grid @min-[80rem]/page:grid-cols-[clamp(22rem,30cqw,31rem)_minmax(0,1fr)] @min-[80rem]/page:grid-rows-[auto_auto_minmax(0,1fr)] @min-[80rem]/page:gap-x-12 @min-[80rem]/page:gap-y-0',
  wrapper: '@min-[80rem]/page:contents',
  asks: '@min-[80rem]/page:col-start-1 @min-[80rem]/page:row-start-1',
  /** The evidence over its commits, since the column is no wider than one of them. */
  changed: '@min-[80rem]/page:grid-cols-1 @min-[80rem]/page:gap-y-2.5',
  answers: '@min-[80rem]/page:col-start-1 @min-[80rem]/page:row-start-2 @min-[80rem]/page:mt-7 @min-[80rem]/page:w-full @min-[80rem]/page:max-w-[19rem]',
  /** `h-0` gives the rows no height of its own, so long code never makes the page scroll. */
  code: '@min-[80rem]/page:col-start-2 @min-[80rem]/page:row-span-3 @min-[80rem]/page:row-start-1 @min-[80rem]/page:h-0 @min-[80rem]/page:min-h-full',
  after: '@min-[80rem]/page:col-start-1 @min-[80rem]/page:row-start-3 @min-[80rem]/page:mt-0 @min-[80rem]/page:self-end @min-[80rem]/page:pt-6',
} as const;
