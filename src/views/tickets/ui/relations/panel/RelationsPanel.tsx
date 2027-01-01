import { useState, type ReactNode, type Ref } from 'react';

import { cn } from '@/shared/lib/cn';
import { Surface } from '@/shared/ui/surfaces/surface';

interface RelationsPanelProps {
  id: string;
  /** What it speaks of; `null` while nothing is open. */
  label: string | null;
  /** The strip of days stands at the right of it. */
  hasStrip: boolean;
  ref?: Ref<HTMLElement>;
  children: ReactNode;
}

/** What is open stands beside the picture, over its right edge, and the picture slides clear of it. */
export function RelationsPanel({ id, label, hasStrip, ref, children }: RelationsPanelProps) {
  // What was open last stays on it while it fades away.
  const [held, setHeld] = useState<{ label: string; children: ReactNode } | null>(null);
  if (label !== null && (held?.label !== label || held.children !== children)) setHeld({ label, children });
  return (
    <Surface ref={ref} id={id} as="aside" role="region" open={label !== null} motion="overlay" aria-label={held?.label} data-testid="tickets-relations-panel" className={cn('absolute bottom-3 top-0 z-10 flex w-97 max-w-[calc(100%-1.5rem)] flex-col [filter:var(--ticket-shadow)]', hasStrip ? 'right-24' : 'right-3')}>
      {held?.children}
    </Surface>
  );
}

const SCROLLS = 'min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none]';

export const OnePaper = ({ children }: { children: ReactNode }) => (
  <div className={cn(SCROLLS, 'rounded-panel bg-[color:var(--color-elevated)] px-5 pb-4 pt-3.5')}>{children}</div>
);

const NOTCH = '9px';
const notchesAt = (edge: '0%' | '100%') =>
  `radial-gradient(circle ${NOTCH} at 0 ${edge}, transparent calc(${NOTCH} - 0.5px), black ${NOTCH}) left / 51% 100% no-repeat, radial-gradient(circle ${NOTCH} at 100% ${edge}, transparent calc(${NOTCH} - 0.5px), black ${NOTCH}) right / 50% 100% no-repeat`;

/** A ticket's two halves, one over the other: what it is, and what came of it. */
export const TwoPapers = ({ head, children }: { head: ReactNode; children: ReactNode }) => (
  <>
    <div className="relative rounded-t-panel bg-[color:var(--color-elevated)] px-5 pb-4.5 pt-4" style={{ mask: notchesAt('100%') }}>
      {head}
      <span aria-hidden className="absolute inset-x-4 -bottom-0.5 h-1 bg-[radial-gradient(circle,var(--color-canvas)_1.6px,transparent_2px)] bg-[length:10px_4px] bg-left bg-repeat-x" />
    </div>
    <div className={cn(SCROLLS, 'rounded-b-panel bg-[color:var(--color-elevated)] px-5 pb-4 pt-1')} style={{ mask: notchesAt('0%') }}>{children}</div>
  </>
);

/** A section's name, and beside it how much of it there is. */
export const PanelHead = ({ name, beside, isFirst = false }: { name: ReactNode; beside?: ReactNode; isFirst?: boolean }) => (
  <h3 className={cn('mb-2 flex items-baseline justify-between gap-3 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', isFirst ? 'mt-0.5' : 'mt-4.5')}>
    <span className="min-w-0 break-keep">{name}</span>
    {beside ? <span className="flex-none font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{beside}</span> : null}
  </h3>
);

/** A row reaches past the text on both sides, and its ground shows under the pointer. */
export const PANEL_ROW = '-mx-2.5 w-[calc(100%+1.25rem)] rounded-chip px-2.5 text-left text-body leading-body outline-none transition-colors hover:bg-[color:var(--color-overlay-2)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
