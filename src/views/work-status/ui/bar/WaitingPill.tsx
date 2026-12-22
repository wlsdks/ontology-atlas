import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';

import type { Monitor } from '../../model/monitor-view';
import { SessionTile } from '../SessionTile';

/** A part that asks for no room: with too little for `children` it wraps under the line, unseen. */
function GivesWay({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className={cn('grid min-w-0 grid-cols-[minmax(0,auto)]', className)}>
      <span className="flex h-5 flex-wrap overflow-hidden">
        <span className="h-5 w-0" />
        {children}
      </span>
    </span>
  );
}

/**
 * Who has waited longest, on the tabs that do not draw the request itself; a press opens it. Where
 * the toolbar runs out of room the age gives way first, then the name, and only then the tab strip.
 */
export function WaitingPill({ monitor: { waits, nowMs, go } }: { monitor: Pick<Monitor, 'waits' | 'nowMs' | 'go'> }) {
  const t = useTranslations('workStatus');
  const [first] = waits;
  if (!first) return null;
  const { sinceMs = null } = first.agent.ask ?? {};
  const age = sinceMs === null ? null : stepAgeOf(sinceMs, nowMs, 'noSign').text;
  const ageWords = age ? t(age.key, age.values) : null;
  return (
    <button
      type="button"
      data-testid="monitor-waiting-pill"
      aria-label={ageWords ? t('bar.wait', { session: first.name, age: ageWords }) : undefined}
      onClick={() => go.openTab('sessions', { session: first.key })}
      className="motion-swap-in ml-2 min-[1200px]:ml-3.5 flex h-8 min-w-min shrink-[999] items-center whitespace-nowrap rounded-card bg-[color:var(--color-amber-source-a12)] pl-1.75 pr-3 text-body leading-body text-[color:var(--color-status-warning)] outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
    >
      <SessionTile number={first.number} hue={first.hue} />
      <GivesWay className="max-w-23 min-[1200px]:max-w-32">
        <span className="min-w-0 flex-[1_1_3rem] truncate pl-2">{first.name}</span>
      </GivesWay>
      <span className="flex-none pl-2 font-[var(--font-weight-emphasis)]">{t('group.needsYou')}</span>
      {ageWords ? <GivesWay className="shrink-[999]"><span className="flex-none pl-2 tabular-nums">{t('age.for', { age: ageWords })}</span></GivesWay> : null}
      {waits.length > 1 ? <span className="flex-none pl-2 tabular-nums">{t('bar.more', { count: waits.length - 1 })}</span> : null}
    </button>
  );
}
