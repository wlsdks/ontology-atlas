import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { RunningAsk } from '@/shared/lib/work-status/signals/running-board';
import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';
import { Button } from '@/shared/ui';
import { CloseButton } from '@/shared/ui/controls/close-button';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { type CheckRecord, sessionColour, SessionTile, useLastWords, useOpenFor, type Monitor, type MonitorSession, type SessionFacts, type Uses } from '@/widgets/work-monitor';

import type { Unit } from '../../model/chart-choice';
import { beganOf, waitsFrom } from '../../model/checks';
import { commitsOf } from '../../model/commits';
import { deedsOf } from '../../model/session-feed';
import { stepsOf } from '../../model/steps';
import { AreaBody, AreaHead, Card, FeedCard } from '../frame/AreaParts';
import { useDeedWords } from '../frame/SessionFeed';
import { Figure } from './cells';
import { useSince } from './SessionRows';

const STEPS_SHOWN = 40;
const MINUTE_MS = 60_000;
const BRANCH_END = 18;
const ROW = 'grid h-10 grid-cols-[minmax(0,130px)_minmax(0,1fr)_64px_76px] items-center gap-x-3 text-body-lg leading-body-lg';

/** What it asks, as far as it is known: a question in words, else the command or the file it wants to go on with. */
function requestOf(ask: RunningAsk): { text: string; isWords: boolean } | null {
  if (ask.kind === 'outside' && ask.question) return { text: ask.question, isWords: true };
  const line = ask.kind === 'outside' ? ask.step?.step.line : ask.line;
  const text = line?.full ?? line?.words.join(' ') ?? (ask.kind === 'outside' ? null : ask.path ?? (ask.question.kind === 'card' ? ask.question.target : null));
  return text ? { text, isWords: false } : null;
}

/** Under this a figure reads 0.0. */
const READS_FROM = 0.05;

function Running({ of: { session, kinds, commands }, checks, unit, nowMs }: { of: SessionFacts; checks: CheckRecord; unit: Unit; nowMs: number }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const since = useSince();
  if (kinds.length === 0 && commands.length === 0) return null;
  // The bars are of the measure chosen over the chart.
  const amountOf = ({ cores, gb }: Uses) => (unit === 'cpu' ? (cores ?? 0) : gb);
  const most = Math.max(...kinds.map(({ uses }) => amountOf(uses)));
  return (
    <Card label={own('glance.runningNow')} testId="computer-running" aside={kinds.length === 0 ? undefined : <span className="grid grid-cols-[76px_76px] gap-x-3 text-right"><span>{t('resources.cpuCores')}</span><span>{t('resources.memoryGb')}</span></span>}>
      <ul>
        {kinds.map(({ key, group, uses }) => (
          <li key={key} data-testid="computer-kind" className={ROW}>
            <span className="truncate text-[color:var(--color-text-primary)]">{group.tool === 'agent' ? t(`tool.${session.agent.tool}`) : t(`load.tool.${group.tool}`)}</span>
            <span aria-hidden>{amountOf(uses) < READS_FROM ? null : <i data-testid="computer-kind-bar" className="block h-3 min-w-0.5 rounded-micro" style={{ width: `${(amountOf(uses) / most) * 100}%`, background: sessionColour(session.hue) }} />}</span>
            <Figure value={uses.cores} />
            <Figure value={uses.gb} />
          </li>
        ))}
        {commands.map(({ step, kind }, index) => {
          const words = step.line.full ?? step.line.words.join(' ');
          const check = checks.get(session.key)?.running.find(({ startedAtMs }) => startedAtMs === step.startedAtMs);
          return (
            <li key={`${step.startedAtMs}:${index}`} data-testid="computer-command" className="flex h-10 items-center justify-between gap-4 text-body-lg leading-body-lg">
              <span title={words} className={cn('min-w-0 truncate text-[color:var(--color-text-primary)]', !kind && 'font-terminal text-code')}>{kind ? own(`kind.${kind}`) : words}</span>
              <span className="flex-none text-body leading-body text-[color:var(--color-text-tertiary)]">{own(check?.isWaiting ? 'waitingFor' : 'runningFor', { age: since(check === undefined ? step.startedAtMs : check.isWaiting ? waitsFrom(check) : beganOf(check), nowMs) })}</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Second({ session, nowMs }: { session: MonitorSession; nowMs: number }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer.glance');
  const openFor = useOpenFor();
  const since = useSince();
  const { tool, branch, startedAtMs } = session.agent;
  const parts = [
    <span key="tool" className="flex-none">{t(`tool.${tool}`)}</span>,
    ...(branch ? [<span key="branch" title={branch} className="flex min-w-0 font-terminal text-code"><MiddleCut name={branch} keepEnd={BRANCH_END} wholeUpTo={BRANCH_END + 12} /></span>] : []),
    ...(session.endedAtMs !== null ? [<span key="for" className="flex-none">{own('endedAgo', { age: since(session.endedAtMs, nowMs) })}</span>]
      : startedAtMs !== null ? [<span key="for" className="flex-none">{openFor(startedAtMs, nowMs)}</span>] : []),
  ];
  return <p className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[color:var(--color-text-secondary)]">{parts.flatMap((part, index) => (index === 0 ? [part] : [<span key={index} aria-hidden>·</span>, part]))}</p>;
}

/** The session that is open: what it asks, what it runs and what it did. */
export function SessionArea({ monitor, checks, session, unit, of, nowMs, onClose, onOpen }: { monitor: Monitor; checks: CheckRecord; session: MonitorSession; unit: Unit; of: SessionFacts | null; nowMs: number; onClose: () => void; onOpen: () => void }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const { root, switches, trail } = monitor;
  const words = useLastWords(root, switches.words && session.endedAtMs === null ? pidOfAgentKey(session.agent.key) : null);
  const { ask } = session.agent;
  const request = ask && requestOf(ask);
  const { sessions, activity } = monitor;
  const minuteMs = Math.floor(nowMs / MINUTE_MS) * MINUTE_MS;
  const commits = useMemo(() => commitsOf(session, { sessions, activity }, minuteMs), [session, sessions, activity, minuteMs]);
  const did = useMemo(() => deedsOf(stepsOf([session], trail.hands, checks).filter(({ asked }) => !asked), STEPS_SHOWN, commits), [session, trail.hands, checks, commits]);
  const eventOf = useDeedWords(nowMs);
  return (
    <>
      <AreaHead sign={<SessionTile number={session.number} hue={session.hue} size={24} />} title={<span title={session.name}>{session.name}</span>} second={<Second session={session} nowMs={nowMs} />}
        actions={(
          <>
            <CloseButton label={own('glance.close')} data-testid="computer-close-session" onClick={onClose} />
            <Button size="sm" variant="primary" data-testid="computer-open-session" onClick={onOpen}>{own('openSession')}</Button>
          </>
        )} />
      <AreaBody>
        {ask === null ? null : (
          <Card testId="computer-question">
            <p className="py-1.5 text-body-lg leading-body-lg text-[color:var(--color-status-warning)]">{t('timeline.wait')}</p>
            {request ? <p className={cn('whitespace-pre-wrap break-words pb-2 text-[color:var(--color-text-primary)]', request.isWords ? 'text-body-lg leading-body-lg' : 'font-terminal text-terminal')}>{request.text}</p> : null}
          </Card>
        )}
        {of ? <Running of={of} checks={checks} unit={unit} nowMs={nowMs} /> : null}
        {did.length > 0 ? <FeedCard hasHead label={own('glance.did')} events={did.map(eventOf)} testId="computer-did" /> : null}
        {words?.request ? <Card label={own('glance.request')} testId="computer-request"><p className="whitespace-pre-wrap break-words py-1.5 text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{words.request.text}</p></Card> : null}
      </AreaBody>
    </>
  );
}
