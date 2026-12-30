import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';
import { SessionTile, type Monitor, type MonitorSession } from '@/widgets/work-monitor';

import { Card } from '../frame/AreaParts';
import { SessionFeed } from '../frame/SessionFeed';
import { EMPHASIS } from './row-parts';

const STEPS_SHOWN = 5;

/** Who works in the folder of `place`, which never says who started what runs there. */
export function SessionsHere({ place, sessions, monitor }: { place: string; sessions: readonly MonitorSession[]; monitor: Monitor }) {
  const t = useTranslations('thisComputer');
  if (sessions.length === 0) return null;
  return (
    <Card label={t('ports.sessionsIn', { folder: place })} testId="ports-sessions-here">
      {sessions.map((session) => (
        <section key={session.key} aria-label={session.name}>
          <div className="flex h-12 items-center gap-3">
            <SessionTile number={session.number} hue={session.hue} size={20} />
            <span title={session.name} className={`min-w-0 flex-1 truncate text-body-lg leading-body-lg text-[color:var(--color-text-primary)] ${EMPHASIS}`}>{session.name}</span>
            <Button size="sm" variant="fill" data-testid="ports-open-session" onClick={() => monitor.go.openTab('sessions', { session: session.key })}>{t('openSession')}</Button>
          </div>
          <SessionFeed session={session} hands={monitor.trail.hands} nowMs={monitor.nowMs} most={STEPS_SHOWN} />
        </section>
      ))}
    </Card>
  );
}
