import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Check } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { Surface } from '@/shared/ui';
import { menuRow, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

const MARGIN = 8;

/** The menu of a project or a folder of the list, where it was asked for; its first row takes the keyboard. */
export function SortMenu({ at, label, surfaceRef, children }: { at: { left: number; top: number }; label: string; surfaceRef: RefObject<HTMLElement | null>; children: ReactNode }) {
  const own = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(at.top);
  useLayoutEffect(() => {
    const menu = own.current!;
    surfaceRef.current = menu;
    setTop(Math.max(MARGIN, Math.min(at.top, window.innerHeight - menu.offsetHeight - MARGIN)));
    menu.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    return () => void (surfaceRef.current = null);
  }, [at, surfaceRef]);
  return (
    <Surface ref={own} open origin="top left" role="menu" aria-label={label} data-testid="work-sort-menu" {...transientSurface('anchored')} style={{ left: at.left, top }} className={cn(menuSurface('raised'), 'atlas-scroll-quiet fixed z-50 max-h-[70vh] w-56 overflow-y-auto')}>
      {children}
    </Surface>
  );
}

export function Choice({ role, isOn, title, onPress, children }: { role: 'menuitemradio' | 'menuitemcheckbox'; isOn: boolean; title?: string; onPress: () => void; children: ReactNode }) {
  return (
    <button type="button" role={role} aria-checked={isOn} title={title} onClick={onPress} className={menuRow('app')}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {isOn ? <Check aria-hidden /> : null}
    </button>
  );
}
