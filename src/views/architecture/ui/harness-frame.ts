/**
 * The Harness shell cannot box its content in `PAGE_FRAME`'s 1600px column (its header rule, tab
 * rail and blueprint docks meet the pane edges), so the cap is paid as a gutter that puts the
 * start line where `PAGE_FRAME` would. `cqw` resolves against `HARNESS_FRAME_CONTAINER`.
 */
export const HARNESS_FRAME_CONTAINER = '@container/harness' as const;

export { HARNESS_GUTTER_X } from '@/shared/ui/layout/page-header-bar';

/**
 * Setup's body composes for the whole pane, so at 2000px and wider its stages and evidence share the
 * width a cap would leave empty. The title bar above it stays on `HARNESS_GUTTER_X`.
 */
export const HARNESS_SETUP_GUTTER_X = 'px-5 md:px-10' as const;

export const HARNESS_GUTTER_LEFT =
  'pl-5 md:pl-[max(2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]' as const;
