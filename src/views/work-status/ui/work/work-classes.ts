import { cn } from '@/shared/lib/cn';
import { menuSurface } from '@/shared/ui/surfaces/menu-surface';

export const FOCUS_CLASS = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
/** A line at the list's foot that opens something. */
export const FOOT_CLASS = `flex h-6 w-full items-center justify-between gap-3 whitespace-nowrap px-4 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)] ${FOCUS_CLASS}`;
/** A menu or a question that hangs from a name in the title bar or in a panel's head. */
export const HANGING_CLASS = cn(menuSurface('app'), 'absolute z-10 w-76 border-[color:var(--color-border-strong)] bg-[color:var(--color-frame)]');
