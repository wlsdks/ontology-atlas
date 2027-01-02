import type { CSSProperties } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { LEFT_AFTER_MS, sessionColour, type EndedCheck } from '@/widgets/work-monitor';

import { CURVE, curvePaths } from '../../model/check-curve';
import { beganOf, ranMs, waitsFrom, type Runs, type waitScale } from '../../model/checks';
import { useSince } from '../overview/SessionRows';

const GROUND = 'relative overflow-hidden rounded-chip bg-[color:var(--color-canvas)] [grid-area:lane]';
/** The words of the last time stand after its line for as long as they fit there; a narrow lane holds them in less of it. */
const WORDS_FIT = { wide: 72, narrow: 42 };
const AFTER = 'left-[calc(var(--at)+8px)]';
const BEFORE = 'right-[calc(100%-var(--at)+8px)]';
const AFTER_WHERE_WIDE = `${AFTER} @max-[860px]/list:left-auto @max-[860px]/list:right-[calc(100%-var(--at)+8px)]`;
const minutesOf = (ms: number) => ms / 60_000;

/** The cores a check used since it began, and where it had ended the last time. */
export function CpuCurve({ row: { of: { session }, check }, last, top, height, nowMs }: { row: Runs; last: EndedCheck | null; top: number; height: number; nowMs: number }) {
  const own = useTranslations('thisComputer.checks');
  const since = useSince();
  const fromMs = beganOf(check);
  // The line reaches the edge with each reading; the seconds since then are not a stop.
  const readAtMs = check.curve.at(-1)?.atMs ?? nowMs;
  const toMs = nowMs - readAtMs < LEFT_AFTER_MS && readAtMs > fromMs ? readAtMs : nowMs;
  const colour = sessionColour(session.hue);
  const lastMs = last === null ? null : ranMs(last);
  const { stretches, gaps } = curvePaths(check.curve, { fromMs, toMs }, top);
  const at = lastMs === null || toMs - fromMs <= lastMs ? null : (100 * lastMs) / (toMs - fromMs);
  return (
    <div data-testid="check-curve" className={GROUND} style={{ height }}>
      {gaps.map(({ from, to }) => (
        <span key={from} data-testid="check-unread" className="@container absolute inset-y-0 bg-[color:var(--color-overlay-2)]" style={{ left: `${from}%`, width: `${to - from}%` }}>
          <span className="absolute bottom-2 left-2.5 hidden whitespace-nowrap text-body leading-body text-[color:var(--color-text-tertiary)] @min-[120px]:block">{own('unread')}</span>
        </span>
      ))}
      <svg aria-hidden viewBox={`0 0 ${CURVE.width} ${CURVE.height}`} preserveAspectRatio="none" className="absolute inset-0 size-full">
        {stretches.map(({ line, ground }) => (
          <g key={line.slice(0, line.indexOf('L'))}>
            <path d={ground} fill={colour} opacity={0.26} />
            <path d={line} fill="none" stroke={colour} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
      {at === null ? null : (
        <>
          <span aria-hidden className="absolute inset-y-0 border-l border-dashed border-[color:var(--color-text-secondary)]" style={{ left: `${at}%` }} />
          <span data-testid="check-last-time" className={cn('absolute top-2 whitespace-nowrap text-body leading-body text-[color:var(--color-text-secondary)]', at > WORDS_FIT.wide ? BEFORE : at > WORDS_FIT.narrow ? AFTER_WHERE_WIDE : AFTER)} style={{ '--at': `${at}%` } as CSSProperties}>{own('lastTook', { age: since(0, lastMs!) })}</span>
        </>
      )}
    </div>
  );
}

type Scale = ReturnType<typeof waitScale>;
const marksOf = ({ span, step }: Scale) => Array.from({ length: Math.floor(span / step) }, (_, index) => (index + 1) * step);

/** The minutes over the bars of the waiting. On a narrow list the last stands alone, or none beside a long note. */
export function WaitHead({ scale, isCrowded }: { scale: Scale; isCrowded: boolean }) {
  const own = useTranslations('thisComputer.checks');
  const t = useTranslations('workStatus');
  const marks = marksOf(scale);
  return (
    <div className="relative h-5 [grid-area:lane]">
      <span className="absolute left-2 @max-[860px]/list:hidden">{own('waited')}</span>
      <div aria-hidden className="absolute inset-x-2 h-5">
        {marks.map((minutes, index) => {
          const isLast = index === marks.length - 1;
          return <span key={minutes} className={cn('absolute whitespace-nowrap', isLast ? '-translate-x-full' : '-translate-x-1/2', (!isLast || isCrowded) && '@max-[860px]/list:hidden')} style={{ left: `${(100 * minutes) / scale.span}%` }}>{t('age.minutes', { minutes })}</span>;
        })}
      </div>
    </div>
  );
}

/** How long a check waits by now. */
export function WaitBar({ check, scale, nowMs }: { check: Runs['check']; scale: Scale; nowMs: number }) {
  // By whole minutes, as its figure: both step together, and nothing moves between.
  const share = Math.min(100, (100 * Math.floor(minutesOf(nowMs - waitsFrom(check)))) / scale.span);
  return (
    <div aria-hidden data-testid="check-wait-bar" className={cn(GROUND, 'h-7')}>
      <div className="absolute inset-x-2 inset-y-0">
        {marksOf(scale).slice(0, -1).map((minutes) => <i key={minutes} className="absolute inset-y-0 w-px bg-[color:var(--color-text-primary)] opacity-10" style={{ left: `${(100 * minutes) / scale.span}%` }} />)}
        <i className="absolute left-0 top-0.75 h-5.5 min-w-1 rounded-chip bg-(--work-unheld-body) transition-[width] duration-(--motion-slow) ease-(--motion-ease) motion-reduce:transition-none" style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}
