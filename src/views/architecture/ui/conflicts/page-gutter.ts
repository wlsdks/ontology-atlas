/** The page's own gutter (`HARNESS_GUTTER_X`), for a sheet whose lower half runs to both edges. */
export const GUTTER = {
  x: 'px-[max(2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]',
  left: 'pl-[max(2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]',
  right: 'pr-[max(2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]',
  /** Numbers of code stand a little into the gutter, so that the code starts right of the names over it. */
  code: 'pl-[max(1.5rem,calc((100cqw_-_var(--page-max))/2_+_1.5rem))]',
} as const;
