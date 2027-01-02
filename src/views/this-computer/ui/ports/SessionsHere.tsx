import { useRef } from 'react';
import { useTranslations } from 'use-intl';

import type { HeldHands } from '@/shared/lib/work-status/signals/step-trail';
import { Button } from '@/shared/ui';
import { SessionTile, useCheckRecord, type CheckRecord, type Monitor, type MonitorSession } from '@/widgets/work-monitor';

import { sessionsAt } from '../../model/ports';
import { deedsOf } from '../../model/session-feed';
import { stepsOf } from '../../model/steps';
import { useBox } from '../chart/Drawing';
import { Card } from '../frame/AreaParts';
import { SessionFeed } from '../frame/SessionFeed';
import { EMPHASIS } from './row-parts';

/** The trail holds fifteen minutes, and no more of it is read here. */
const STEPS_AT_MOST = 40;
const STEPS_AT_LEAST = 5;
const STEP = { least: 48, most: 76 };
/** The card's label and its padding, and the name of a session. */
const AROUND = 42;
const NAME = 48;

function Session({ session, count, hands, checks, monitor }: { session: MonitorSession; count: number; hands: HeldHands; checks: CheckRecord; monitor: Monitor }) {
  const t = useTranslations('thisComputer');
  const feed = useRef<HTMLDivElement>(null);
  const height = useBox(feed)?.height ?? 0;
  return (
    <section aria-label={session.name} className="flex min-h-0 flex-col" style={{ flex: `${count} 0 ${NAME + Math.min(count, STEPS_AT_LEAST) * STEP.least}px` }}>
      <div className="flex h-12 flex-none items-center gap-3">
        <SessionTile number={session.number} hue={session.hue} size={20} />
        <span title={session.name} className={`min-w-0 flex-1 truncate text-body-lg leading-body-lg text-[color:var(--color-text-primary)] ${EMPHASIS}`}>{session.name}</span>
        <Button size="sm" variant="fill" data-testid="ports-open-session" onClick={() => monitor.go.openTab('sessions', { session: session.key })}>{t('openSession')}</Button>
      </div>
      {count === 0 ? null : <div ref={feed} className="relative min-h-0 flex-1"><div className="absolute inset-0"><SessionFeed session={session} hands={hands} checks={checks} nowMs={monitor.nowMs} most={Math.max(1, Math.floor(height / STEP.least))} /></div></div>}
    </section>
  );
}

/** Who works in the worktree `worktreeId`, which never says who started what runs there. As many steps of each stand as reach the foot. */
export function SessionsHere({ worktreeId, monitor }: { worktreeId: string | null; monitor: Monitor }) {
  const t = useTranslations('thisComputer.ports');
  const checks = useCheckRecord(monitor.root);
  const worktree = monitor.worktrees.find(({ id }) => id === worktreeId);
  const sessions = sessionsAt(monitor.sessions, worktreeId);
  if (worktree === undefined || sessions.length === 0) return null;
  const { hands } = monitor.trail;
  const counts = sessions.map((session) => deedsOf(stepsOf([session], hands, checks), STEPS_AT_MOST).length);
  const tall = (step: number, atMost: number) => counts.reduce((sum, count) => sum + NAME + Math.min(count, atMost) * step, AROUND);
  return (
    <div data-testid="ports-sessions-here" className="flex flex-col" style={{ flex: `1 0 ${tall(STEP.least, STEPS_AT_LEAST)}px`, maxHeight: tall(STEP.most, STEPS_AT_MOST) }}>
      <Card label={t('sessionsIn', { folder: worktree.path.split('/').at(-1)! })} fills>
        <div className="flex h-full flex-col">{sessions.map((session, index) => <Session key={session.key} session={session} count={counts[index]!} hands={hands} checks={checks} monitor={monitor} />)}</div>
      </Card>
    </div>
  );
}
