import { useRef, type ReactNode, type Ref } from 'react';

import { cn } from '@/shared/lib/cn';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';

/** What stands over the lists beside the sheet: it fills the height the place gives it, its body scrolling. */
export const PLACE_CARD = 'flex h-full flex-col overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--frame-elevated)] text-body leading-body text-[color:var(--color-text-secondary)]';

/** Its cross stands level with the first line, its glyph at the edge of the text. */
export const PLACE_CLOSE = '-mr-2 -mt-1.5';

/**
 * The body of such a card. The place reads the height of what is in it (`data-place-content`), not its
 * own, so a card that was cut short still says how tall it would be.
 */
export function PlaceBody({ className, hasFade = true, children }: { className?: string; /** More under its foot fades out. */ hasFade?: boolean; children: ReactNode }) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const edges = useScrollEdges(bodyRef);
  return (
    <div ref={bodyRef} data-place-body style={hasFade ? scrollEdgeMask(edges === 'both' || edges === 'bottom' ? 'bottom' : null) : undefined} className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div data-place-content className={className}>{children}</div>
    </div>
  );
}

export function PlaceCard({ label, testId, header, footer, cardRef, className, children }: { label: string; testId: string; header: ReactNode; footer?: ReactNode; cardRef?: Ref<HTMLElement>; className?: string; children?: ReactNode }) {
  return (
    <section ref={cardRef} aria-label={label} data-testid={testId} className={cn(PLACE_CARD, className)}>
      <header className="flex flex-none items-start gap-3 px-4 pb-2 pt-3">{header}</header>
      {children ? <PlaceBody className="px-4 pb-4">{children}</PlaceBody> : null}
      {footer ? <footer className="flex flex-none items-center gap-2 border-t border-[color:var(--color-divider)] px-4 py-3">{footer}</footer> : null}
    </section>
  );
}
