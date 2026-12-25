import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';

/** What a menu opens over: the map, whose surfaces are cool, or the app's own warm ground. */
export type MenuGround = 'map' | 'app';
/** `raised` is a plate of the app's ground, whose own colour the menu would otherwise share. */
type MenuBox = MenuGround | 'raised';

const SURFACE: Record<MenuBox, string> = {
  map: 'border-[color:var(--map-menu-border)] bg-[color:var(--map-menu-surface)]',
  app: 'border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)]',
  raised: 'border-[color:var(--color-border-strong)] bg-[color:var(--color-frame)]',
};

const RULE: Record<MenuGround, string> = {
  map: 'bg-[color:var(--map-menu-border)]',
  app: 'bg-[color:var(--color-divider)]',
};

const ICON: Record<MenuGround, string> = {
  map: '[&>svg]:text-[color:var(--map-panel-text-secondary)]',
  app: '[&>svg]:text-[color:var(--color-text-tertiary)]',
};

/** What is said beside or under a row's label. */
const SECOND_INK: Record<MenuGround, string> = {
  map: 'text-[color:var(--map-panel-text-secondary)]',
  app: 'text-[color:var(--color-text-tertiary)]',
};

/** The box of a menu, the highest step of the map's three (`docs/DESIGN-SYSTEM.md` "Surface contracts"). */
export function menuSurface(ground: MenuBox): string {
  return cn('rounded-card border p-1 shadow-[var(--shadow-elevation-2)]', SURFACE[ground]);
}

/** One menu row: 32px, or 48 with a second line under its label. Rows stand without a gap. */
export function menuRow(ground: MenuGround, { active = false, className }: { active?: boolean; className?: string } = {}): string {
  return controlClass({
    shape: 'row',
    scope: ground === 'map' ? 'panel' : 'app',
    tone: 'strong',
    hoverSurface: 'lift',
    active,
    className: cn(
      'min-h-8 gap-2.5 px-2.5 py-1.5 leading-body [&>svg]:size-4 [&>svg]:shrink-0',
      ICON[ground],
      active && ground === 'map' && 'bg-[color:var(--map-panel-row-active)]',
      className,
    ),
  });
}

/** A row's second line, or the count at its end. */
export function menuRowNote(ground: MenuGround): string {
  return cn('text-label leading-label', SECOND_INK[ground]);
}

/** The line between two groups of rows, edge to edge inside the box. */
export function menuRule(ground: MenuGround): string {
  return cn('-mx-1 my-1 h-px shrink-0', RULE[ground]);
}
