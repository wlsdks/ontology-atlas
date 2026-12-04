import { useTranslations } from 'use-intl';

import { RollingCount } from '@/features/work-run';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui';
import { WorkProgress } from '@/shared/motion/status-glyphs/WorkProgress';

import type { UnknownFigure } from '../model/unknown-figures';

const FIGURE_LABEL = { unread: 'figureUnread', needsRun: 'figureNeedsRun', forYou: 'figureForYou' } as const;

/**
 * The screen's one drawing, read left to right: lines enter as Not read yet, the agent's reading
 * runs along the path, and two outcomes leave at its end. Each figure selects the list below.
 */
export function UnknownsBand({
  counts,
  selected,
  onSelect,
  running,
}: {
  counts: Record<UnknownFigure, number>;
  selected: UnknownFigure;
  onSelect: (figure: UnknownFigure) => void;
  running: boolean;
}) {
  const t = useTranslations('unknowns');
  const figure = (id: UnknownFigure) => (
    <button
      type="button"
      data-testid={`unknowns-figure-${id}`}
      data-count={counts[id]}
      aria-pressed={selected === id}
      onClick={() => onSelect(id)}
      className={controlClass({
        shape: 'card',
        active: selected === id,
        className: cn(
          'atlas-touch-floor h-[4.5rem] min-w-0 flex-col items-start justify-center gap-1 px-4 text-left',
          'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
          selected !== id && 'bg-[color:var(--color-overlay-1)] hover:bg-[color:var(--color-overlay-2)]',
        ),
      })}
    >
      <RollingCount
        value={counts[id]}
        className="text-display leading-display-tight font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]"
      />
      <span className={cn('max-w-full truncate text-body', selected === id ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
        {t(FIGURE_LABEL[id])}
      </span>
    </button>
  );

  return (
    <div
      role="group"
      aria-label={t('title')}
      data-testid="unknowns-band"
      data-running={running || undefined}
      className="grid max-w-[52rem] grid-cols-[minmax(7.5rem,15rem)_minmax(3rem,1fr)_minmax(7.5rem,15rem)] items-center"
    >
      {figure('unread')}
      <div aria-hidden className="relative h-[9.5rem] min-w-0">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <path
            d="M0 50 H38 C62 50 62 23.7 100 23.7 M38 50 C62 50 62 76.3 100 76.3"
            fill="none"
            stroke="var(--color-border-strong)"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {running ? (
          <div data-testid="unknowns-band-working" className="absolute left-0 top-1/2 w-[38%] -translate-y-1/2">
            <WorkProgress phase="running" done={0} total={null} label={t('turnRunning')} />
          </div>
        ) : null}
      </div>
      <div className="grid min-w-0 gap-2">
        {figure('needsRun')}
        {figure('forYou')}
      </div>
    </div>
  );
}
