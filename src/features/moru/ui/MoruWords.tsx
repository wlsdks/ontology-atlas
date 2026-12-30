import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';

import type { WordsPlace } from '../model/words-place';

const FADE_MS = 120;

/** A box of words beside him, with a tail in the same steps he is drawn in. */
export function MoruWords({ open, place, tone = 'plain', tailFromEdge, testId, className, children }: {
  open: boolean;
  place: WordsPlace;
  tone?: 'plain' | 'waiting';
  tailFromEdge: number;
  testId: string;
  className?: string;
  children: ReactNode;
}) {
  const { mounted, exiting } = usePanelPresence(open, FADE_MS);
  if (!mounted) return null;
  const { left, right, top, bottom, maxWidth } = place;
  return (
    <div
      data-moru-own=""
      data-over-page=""
      data-testid={testId}
      data-topology-camera-obstacle="none"
      inert={exiting}
      style={{ left, right, top, bottom, maxWidth }}
      className={cn(
        'fixed rounded-panel border text-body leading-body text-[color:var(--color-text-primary)] transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)] starting:opacity-0',
        tone === 'waiting'
          ? 'z-50 border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-elevated)] bg-[linear-gradient(var(--color-amber-source-a08),var(--color-amber-source-a08))]'
          : 'z-20 border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)]',
        exiting && 'pointer-events-none opacity-0',
        className,
      )}
    >
      <Tail place={place} fromEdge={tailFromEdge} tone={tone} />
      {children}
    </div>
  );
}

function Tail({ place, fromEdge, tone }: { place: WordsPlace; fromEdge: number; tone: 'plain' | 'waiting' }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 6 14"
      shapeRendering="crispEdges"
      style={place.level === 'head' ? { top: fromEdge } : { bottom: fromEdge }}
      className={cn('absolute h-3.5 w-1.5', place.side === 'right' ? '-left-1.5' : '-right-1.5 -scale-x-100')}
    >
      <path d="M6 0h-2v2h-2v2h-2v4h2v2h2v2h2z" className="fill-[color:var(--color-elevated)]" />
      {tone === 'waiting' ? <path d="M6 0h-2v2h-2v2h-2v4h2v2h2v2h2z" className="fill-[color:var(--color-amber-source-a08)]" /> : null}
      <path
        d="M4 0h2v1h-2zM3 1h1v2h-1zM1 3h2v1h-2zM0 4h1v4h-1zM1 8h2v1h-2zM3 9h1v2h-1zM4 11h2v1h-2z"
        className={tone === 'waiting' ? 'fill-[color:var(--color-amber-source-a35)]' : 'fill-[color:var(--color-border-strong)]'}
      />
    </svg>
  );
}
