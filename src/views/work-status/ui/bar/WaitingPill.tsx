import { useTranslations } from 'use-intl';

import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';

import type { Monitor } from '../../model/monitor-view';
import { SessionTile } from '../SessionTile';

/**
 * Who has waited longest, on the tabs that do not draw the request itself; a press opens it. Where
 * the toolbar runs out of room the name gives way first, then the tab strip.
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
      className="motion-swap-in ml-3.5 grid h-8 min-w-min shrink-[999] auto-cols-auto grid-flow-col grid-cols-[auto_minmax(0,auto)] items-center gap-2 whitespace-nowrap rounded-card bg-[color:var(--color-amber-source-a12)] pl-1.75 pr-3 text-body leading-body text-[color:var(--color-status-warning)] outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
    >
      <SessionTile number={first.number} hue={first.hue} />
      {/* A name with room for only a letter or two wraps under the line and is not seen. */}
      <span className="flex h-5 max-w-21 flex-wrap overflow-hidden min-[1200px]:max-w-30">
        <span className="h-5 w-0" />
        <span className="min-w-0 flex-[1_1_2.5rem] truncate">{first.name}</span>
      </span>
      <span className="font-[var(--font-weight-emphasis)]">{t('group.needsYou')}</span>
      {ageWords ? <span className="tabular-nums">{t('age.for', { age: ageWords })}</span> : null}
      {waits.length > 1 ? <span className="tabular-nums">{t('bar.more', { count: waits.length - 1 })}</span> : null}
    </button>
  );
}
