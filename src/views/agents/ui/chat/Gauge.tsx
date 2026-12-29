import type { CSSProperties } from 'react';

import type { LimitLevel } from '@/entities/agent-usage';
import type { LimitWords, UsedLimit } from '@/features/agent-accounts';
import { cn } from '@/shared/lib/cn';

/** Only the last part of a limit is told apart: under that the number says it. */
const INK: Record<LimitLevel, { figure: string; bar: string }> = {
  calm: { figure: 'text-[color:var(--color-text-primary)]', bar: 'bg-[color:var(--color-text-secondary)]' },
  notice: { figure: 'text-[color:var(--color-text-primary)]', bar: 'bg-[color:var(--color-text-secondary)]' },
  warning: { figure: 'text-[color:var(--color-status-warning)]', bar: 'bg-[color:var(--color-status-warning)]' },
};
const OLD_INK = { figure: 'text-[color:var(--color-text-tertiary)]', bar: 'bg-[color:var(--color-text-quaternary)]' };

/** Takes the bar away 2px at each side of the time line, whatever ground shows through. */
const gapAround = (at: string): CSSProperties => ({
  maskImage: `linear-gradient(to right, black calc(${at} - 3px), transparent 0, transparent calc(${at} + 3px), black 0)`,
});

/**
 * How much of one limit is used, how long until it starts anew, and a line where the time stands: a bar past it may run out
 * first. Drawn back with the time it was read once that is long ago (`asOf`), and then without the line.
 */
export function Gauge({ limit, words, asOf }: { limit: UsedLimit; words: LimitWords; asOf: string | null }) {
  const ink = asOf ? OLD_INK : INK[limit.level];
  const time = limit.passed === null ? null : `${limit.passed * 100}%`;
  return (
    <div data-testid="agents-account-limit" data-limit-window={limit.window} data-level={limit.level} className="pointer-events-none min-w-0 text-body leading-body whitespace-nowrap">
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="text-[color:var(--color-text-secondary)]">{words.name}</span>
        <span className={cn('text-question leading-question font-[var(--font-weight-strong)] tabular-nums', ink.figure)}>{limit.percent}%</span>
        <span title={words.resets} className="pointer-events-auto relative ml-auto min-w-0 truncate text-[color:var(--color-text-tertiary)] tabular-nums">{asOf ?? words.resetsIn}</span>
      </div>
      <div aria-hidden className="relative mt-2 h-3">
        <span className="absolute inset-0 overflow-hidden rounded-micro bg-[color:var(--color-overlay-3)]" style={time === null ? undefined : gapAround(time)}>
          <span
            className={cn('block h-full origin-left transition-transform duration-[var(--motion-slow)] ease-[var(--motion-ease)] motion-reduce:transition-none', ink.bar)}
            style={{ transform: `scaleX(${Math.min(1, limit.percent / 100)})` }}
          />
        </span>
        {time === null ? null : <span data-testid="agents-account-time" className="absolute -inset-y-1 -ml-px w-0.5 bg-[color:var(--color-text-primary)]" style={{ left: time }} />}
      </div>
    </div>
  );
}
