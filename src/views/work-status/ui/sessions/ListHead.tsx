import { useTranslations } from 'use-intl';

import { writeSessionListRead } from '@/shared/lib/preferences/work-status-preferences';
import type { SessionListStatus } from '@/shared/lib/work-status/use-agent-sessions';

import type { MonitorSession } from '../../model/monitor-view';
import { sessionListLine } from '../../model/session-list-line';
import { SessionTile } from '../SessionTile';
import { useAge } from './use-age';

const FOCUS_CLASS = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** A wait that started under the person's hand: a press brings its card. It never answers. */
function ArrivalPill({ waits, nowMs, small, onPress }: { waits: readonly MonitorSession[]; nowMs: number; small: boolean; onPress: () => void }) {
  const t = useTranslations('workStatus');
  const longest = waits[0]!;
  const { words } = useAge(longest.agent.ask?.sinceMs ?? nowMs, nowMs);
  return (
    <button
      type="button"
      data-testid="monitor-arrival"
      onClick={onPress}
      className={`motion-swap-in ml-3 flex h-8 items-center gap-2 rounded-card bg-[color:var(--color-amber-source-a12)] pl-1.75 pr-3 text-body leading-body tabular-nums text-[color:var(--color-status-warning)] ${FOCUS_CLASS}`}
    >
      <SessionTile number={longest.number} hue={longest.hue} />
      <span className={`truncate ${small ? 'max-w-21' : 'max-w-30'}`}>{longest.name}</span>
      <span className="font-[var(--font-weight-emphasis)]">{t('group.needsYou')}</span>
      <span>{t('age.for', { age: words })}</span>
      {waits.length > 1 ? <span>{t('bar.more', { count: waits.length - 1 })}</span> : null}
    </button>
  );
}

/** The list's first line when no card heads it: no session waits, one that began to wait under the hand, or why no wait can be told. */
export function ListHead({ refused, status, waits, nowMs, small, onShowWaits }: { refused: boolean; status: SessionListStatus; waits: readonly MonitorSession[]; nowMs: number; small: boolean; onShowWaits: () => void }) {
  const t = useTranslations('workStatus');
  const line = sessionListLine(status);
  if (waits.length > 0) return <ArrivalPill waits={waits} nowMs={nowMs} small={small} onPress={onShowWaits} />;
  return (
    <p data-testid="monitor-list-line" className="flex h-7 items-center gap-2 pl-5 text-body leading-body text-[color:var(--color-text-secondary)]">
      {refused ? t('idle.unreadTitle') : line.kind === 'off' ? (
        <>
          {t('sessions.chip.off')}
          <button type="button" data-testid="monitor-list-turn-on" onClick={() => writeSessionListRead(true)} className={`h-6 rounded-chip px-1.5 text-[color:var(--color-indigo-accent)] ${FOCUS_CLASS}`}>{t('reads.turnOn')}</button>
        </>
      ) : line.kind === 'unreadable' ? t('sessions.chip.unreadable') : line.kind === 'hidden' ? null : t('list.calm')}
    </p>
  );
}
