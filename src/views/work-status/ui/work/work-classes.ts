import { cn } from '@/shared/lib/cn';
import { menuSurface } from '@/shared/ui/surfaces/menu-surface';

export const FOCUS_CLASS = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
/** What stands above the ground of the list or of a page: a button, a group, a card. */
export const RAISED_CLASS = 'bg-[color:var(--color-overlay-2)] shadow-[inset_0_1px_0_var(--color-overlay-2)]';
/** A group of a place from the list's foot. */
export const PLACE_CARD_CLASS = cn('rounded-panel', RAISED_CLASS);
/** A row of the list. The one that is open is raised. */
export const rowClass = (isOpen: boolean) => cn('mx-2 rounded-card transition-colors', isOpen ? 'bg-[color:var(--color-overlay-3)] shadow-[inset_0_1px_0_var(--color-overlay-2)]' : 'hover:bg-[color:var(--color-overlay-2)]');
export const rowPressClass = cn('w-full rounded-[inherit] px-3 text-left', FOCUS_CLASS);
/** A menu or a question that hangs from a name in the title bar or in a panel's head. */
export const HANGING_CLASS = cn(menuSurface('app'), 'absolute z-10 w-76 border-[color:var(--color-border-strong)] bg-[color:var(--color-frame)]');
