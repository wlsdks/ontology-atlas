import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { Monitor } from '../../model/monitor-view';
import { heldSamples, NO_SAMPLES, vitalsOf } from '../bar/computer-vitals';
import { shareOf } from './computer-line';
import { FOOT_CLASS } from './work-classes';

/** This computer in one line at the list's foot; a press opens Resources, with Timeline and Worktrees beside it. */
export function ComputerLine({ monitor }: { monitor: Monitor }) {
  const t = useTranslations('workStatus');
  const { load: { sample }, nowMs, go } = monitor;
  const [samples, setSamples] = useState(NO_SAMPLES);
  const held = heldSamples(samples, sample, nowMs);
  if (held !== samples) setSamples(held);
  const vitals = vitalsOf(monitor, held);
  const shares = (['cpu', 'memory'] as const).map((id) => ({ id, share: shareOf(vitals[id]) })).filter(({ share }) => share.kind !== 'reading');
  return (
    <button type="button" data-testid="work-computer" title={t('bar.open')} onClick={() => go.openTab('resources')} className={FOOT_CLASS}>
      <span>{t('startWork.computer')}</span>
      <span className="flex gap-3">
        {shares.map(({ id, share }) => (
          <span
            key={id}
            className={cn(
              share.kind === 'share' && share.over && 'font-[var(--font-weight-emphasis)] text-[color:var(--color-status-warning)]',
              share.kind === 'share' && share.staleSinceMs !== null && 'text-[color:var(--color-text-tertiary)]',
            )}
          >
            {share.kind === 'share' ? `${t(`timeline.${id}`)} ${share.percent}%` : share.kind === 'reading' ? null : t(`bar.${share.kind}`, { what: t(`timeline.${id}`) })}
          </span>
        ))}
      </span>
    </button>
  );
}
