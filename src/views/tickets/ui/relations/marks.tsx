import { cn } from '@/shared/lib/cn';
import { PAGE_TITLE } from '@/shared/ui/tokens/page-frame';

export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
export const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
export const SECONDARY = 'text-[color:var(--color-text-secondary)]';
export const PRIMARY = 'text-[color:var(--color-text-primary)]';
/** A heading in what is opened. */
export const HEAD_IN_OPENED = 'text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]';

/** The name of what is opened. It takes the focus where the row that opened it went away. */
export const OPENED_HEAD = cn(PAGE_TITLE, 'break-words text-title leading-title font-[var(--font-weight-strong)] outline-none');
