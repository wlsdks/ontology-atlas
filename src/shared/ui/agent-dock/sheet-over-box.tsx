import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { useScrollEdgeFade } from '@/shared/lib/use-scroll-edge-fade';

import { menuSurface } from '../surfaces/menu-surface';
import { Surface } from '../surfaces/surface';

/** A sheet over the message box, as wide as its card, which it is placed by. */
export function SheetOverBox({ open, testId, children }: { open: boolean; testId: string; children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute -inset-x-px bottom-full z-20 mb-2">
      <Surface open={open} origin="bottom right" motion="overlay" className="pointer-events-auto" data-testid={testId}>
        {/* A press on the sheet's ground is no press on the card, which would write in its box. */}
        <div className={cn(menuSurface('raised'), 'flex max-h-[min(440px,calc(100dvh-15rem))] flex-col')} onMouseDown={(event) => event.stopPropagation()}>
          {children}
        </div>
      </Surface>
    </div>
  );
}

/** Fades at its foot while more rows stand below; at its head the name of the rows stays in place. */
export function SheetOptions({ children, className, ...list }: Omit<ComponentProps<'div'>, 'role' | 'style'>) {
  const { scrollRef, contentRef, measure, mask } = useScrollEdgeFade({ isTopHeld: true });
  return (
    <div
      {...list}
      ref={scrollRef}
      role="listbox"
      onScroll={measure}
      style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      className={cn('atlas-scroll-quiet min-h-0 scroll-pt-8 overflow-y-auto overscroll-contain', className)}
    >
      <div ref={contentRef}>{children}</div>
    </div>
  );
}
