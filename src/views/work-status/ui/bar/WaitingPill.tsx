import { useLayoutEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';

import type { Monitor, MonitorSession } from '../../model/monitor-view';
import { SessionTile } from '../SessionTile';

/** The least of a longer name still worth reading. */
const NAME_FLOOR_PX = 40;

/**
 * Says on the pill what the toolbar has room for: `all`, `name` without the age, or `none` of both.
 * Written and measured in one go, before the frame is painted.
 */
function useRoom() {
  const pill = useRef<HTMLButtonElement>(null);
  const name = useRef<HTMLSpanElement>(null);
  const fit = () => {
    if (!pill.current || !name.current) return;
    const tabs = pill.current.parentElement?.querySelector('[role=tablist]');
    pill.current.dataset.room = 'all';
    if (!tabs || tabs.scrollWidth <= tabs.clientWidth) return;
    pill.current.dataset.room = 'name';
    if (name.current.clientWidth < Math.min(name.current.scrollWidth, NAME_FLOOR_PX)) pill.current.dataset.room = 'none';
  };
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const toolbar = pill.current?.closest('[data-page-toolbar]');
    if (!toolbar || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(toolbar);
    if (toolbar.lastElementChild) observer.observe(toolbar.lastElementChild);
    return () => observer.disconnect();
  }, []);
  return { pill, name };
}

/**
 * Who has waited longest, on the tabs that do not draw the request itself; a press opens it. Where
 * the toolbar runs out of room the age gives way first, then the name, and only then the tab strip.
 */
export function WaitingPill({ monitor: { waits, nowMs, go } }: { monitor: Pick<Monitor, 'waits' | 'nowMs' | 'go'> }) {
  const [first] = waits;
  return first ? <Pill first={first} others={waits.length - 1} nowMs={nowMs} onOpen={() => go.openTab('sessions', { session: first.key })} /> : null;
}

function Pill({ first, others, nowMs, onOpen }: { first: MonitorSession; others: number; nowMs: number; onOpen: () => void }) {
  const t = useTranslations('workStatus');
  const { pill, name } = useRoom();
  const { sinceMs = null } = first.agent.ask ?? {};
  const age = sinceMs === null ? null : stepAgeOf(sinceMs, nowMs, 'noSign').text;
  const ageWords = age ? t(age.key, age.values) : null;
  return (
    <button
      ref={pill}
      type="button"
      data-testid="monitor-waiting-pill"
      aria-label={ageWords ? t('bar.wait', { session: first.name, age: ageWords }) : undefined}
      onClick={onOpen}
      className="group/pill motion-swap-in ml-2 flex h-8 min-w-min shrink-[999] items-center gap-2 whitespace-nowrap rounded-card bg-[color:var(--color-amber-source-a12)] pl-1.75 pr-3 text-body leading-body text-[color:var(--color-status-warning)] outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] data-[room=all]:shrink-0 min-[1200px]:ml-3.5"
    >
      <SessionTile number={first.number} hue={first.hue} />
      <span className="grid min-w-0 max-w-21 grid-cols-[minmax(0,auto)] group-data-[room=none]/pill:hidden min-[1200px]:max-w-30">
        <span ref={name} className="truncate">{first.name}</span>
      </span>
      <span className="flex-none font-[var(--font-weight-emphasis)]">{t('group.needsYou')}</span>
      {ageWords ? <span className="flex-none tabular-nums group-data-[room=name]/pill:hidden group-data-[room=none]/pill:hidden">{t('age.for', { age: ageWords })}</span> : null}
      {others > 0 ? <span className="flex-none tabular-nums">{t('bar.more', { count: others })}</span> : null}
    </button>
  );
}
