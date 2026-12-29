import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { SessionHue } from '../../model/monitor-view';
import { sessionColour } from '../bar/session-colour';
import { useAge } from './use-age';

const CHIP_CLASS = 'inline-flex h-5.5 flex-none items-center gap-1.5 whitespace-nowrap rounded-chip px-2 text-label font-[var(--font-weight-emphasis)] tabular-nums';

/** The mark of a step that runs now, in its session's colour. */
export const RunningBar = ({ hue, small = false }: { hue: SessionHue; small?: boolean }) => (
  <span aria-hidden className={cn('h-1 flex-none rounded-full', small ? 'w-2' : 'w-2.5')} style={{ background: sessionColour(hue) }} />
);

/** How long a step has run, in its session's colour. */
export function RunningChip({ hue, sinceMs, nowMs }: { hue: SessionHue; sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.row');
  const age = useAge(sinceMs, nowMs);
  return (
    <span className={cn(CHIP_CLASS, 'text-[color:var(--color-text-primary)]')} style={{ background: `color-mix(in srgb, ${sessionColour(hue)} 20%, transparent)` }}>
      <RunningBar hue={hue} />
      {age.underOneSecond ? t('justStarted') : t('running', { age: age.words })}
    </span>
  );
}
