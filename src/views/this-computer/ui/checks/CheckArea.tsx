import { ArrowDown } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { CloseButton } from '@/shared/ui/controls/close-button';
import { checkKeyOf, gigabytes, SessionTile, type CheckRecord, type Monitor, type MonitorSession, type SessionFacts } from '@/widgets/work-monitor';

import { beganOf, isEnded, isIdle, lastTimeOf, ranMs, waitsFrom, type CheckBoard, type Ended, type Runs } from '../../model/checks';
import { clockMinute } from '../../model/clock';
import { commitsOf } from '../../model/commits';
import { deedsOf } from '../../model/session-feed';
import { stepsOf } from '../../model/steps';
import { AreaBody, AreaHead, Card, FactList, FeedCard } from '../frame/AreaParts';
import type { FeedEvent } from '../frame/Feed';
import { useDeedWords, useEndedWords, useTookWords } from '../frame/SessionFeed';
import { useSince } from '../overview/SessionRows';
import { ChangedFiles, Outcome, SessionNow } from './CheckRows';

const DEEDS_SHOWN = 12;
const MINUTE_MS = 60_000;
/** A lock that is free is taken in a moment, which is no waiting. */
const WAITS_FROM_MS = 1_000;
const waitedMsOf = (check: Runs['check']) => (check.waitedFromMs === null ? 0 : beganOf(check) - check.waitedFromMs);
const hasWaited = (check: Runs['check']) => waitedMsOf(check) >= WAITS_FROM_MS;
const sign = <ArrowDown className="size-4" strokeWidth={1.6} />;
const tileOf = ({ number, hue }: MonitorSession) => <SessionTile number={number} hue={hue} size={20} />;
const Aside = ({ children }: { children: ReactNode }) => <span className="ml-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{children}</span>;
const Command = ({ words }: { words: string }) => <span title={words} className="min-w-0 truncate font-terminal text-code">{words}</span>;

interface At {
  atMs: number;
  event: FeedEvent;
}

/** What the session did, newest first: its steps, when it began to wait, and its checks that ended before the steps still held. */
function useDid(monitor: Monitor, checks: CheckRecord, session: MonitorSession, live: Runs | null): FeedEvent[] {
  const own = useTranslations('thisComputer');
  const { sessions, activity, trail: { hands }, nowMs } = monitor;
  const eventOf = useDeedWords(nowMs);
  const ended = useEndedWords();
  const took = useTookWords();
  const minuteMs = Math.floor(nowMs / MINUTE_MS) * MINUTE_MS;
  const commits = useMemo(() => commitsOf(session, { sessions, activity }, minuteMs), [session, sessions, activity, minuteMs]);
  // Its waiting is told over this already.
  const waitsKey = live?.check.isWaiting ? live.check.key : null;
  const steps = useMemo(() => stepsOf([session], hands, checks).filter(({ asked, subagent, step }) => !asked && checkKeyOf(subagent, step) !== waitsKey), [session, hands, checks, waitsKey]);
  const deeds = useMemo(() => deedsOf(steps, DEEDS_SHOWN, commits), [steps, commits]);
  const oldestMs = Math.min(Infinity, ...steps.map(({ step }) => step.startedAtMs));
  const before = (checks.get(session.key)?.ended ?? []).filter(({ startedAtMs }) => startedAtMs < oldestMs);
  const all: At[] = [
    ...deeds.map((deed, index): At => ({ atMs: deed.does === 'commit' ? deed.commit.atMs : (deed.newest.overAtMs ?? Infinity), event: eventOf(deed, index) })),
    ...before.map((check): At => ({ atMs: check.endedAtMs, event: { key: check.key, time: clockMinute(check.endedAtMs), ...ended(own(`kind.${check.kind}`), check.outcome), detail: { text: check.words, face: 'command' }, took: took(ranMs(check)) } })),
    ...(live && live.check.waitedFromMs !== null && live.check.cameAtMs !== null && hasWaited(live.check) ? [{ atMs: live.check.waitedFromMs, event: { key: 'began-waiting', time: clockMinute(live.check.waitedFromMs), mark: sign, title: own('checks.beganWaiting'), detail: { text: live.check.words, face: 'command' as const } } }] : []),
  ];
  return all.sort((a, b) => (a.atMs === b.atMs ? 0 : b.atMs - a.atMs)).slice(0, DEEDS_SHOWN).map(({ event }) => event);
}

/** Whose checks ran and ended while this one waited: the turns do go round. */
function useMeanwhile({ running }: CheckBoard, checks: CheckRecord, sessions: readonly SessionFacts[], { check }: Runs, nowMs: number): FeedEvent[] {
  const own = useTranslations('thisComputer');
  const t = useTranslations('workStatus');
  const since = useSince();
  const ended = useEndedWords();
  const took = useTookWords();
  const fromMs = waitsFrom(check);
  const over = sessions.flatMap(({ session }) => (checks.get(session.key)?.ended ?? []).filter(({ endedAtMs }) => endedAtMs > fromMs).map((each) => ({ session, each }))).sort((a, b) => b.each.endedAtMs - a.each.endedAtMs);
  return [
    ...running.map(({ of: { session }, check: each }, index): FeedEvent => ({ key: each.key + session.key, time: index === 0 ? own('glance.now') : '', mark: tileOf(session), title: own('glance.running', { kind: own(`kind.${each.kind}`) }), detail: { text: session.name, face: 'words' }, took: t('age.for', { age: since(beganOf(each), nowMs) }) })),
    ...over.slice(0, DEEDS_SHOWN).map(({ session, each }): FeedEvent => ({ key: each.key + session.key, time: clockMinute(each.endedAtMs), ...ended(own(`kind.${each.kind}`), each.outcome), mark: tileOf(session), detail: { text: session.name, face: 'words' }, took: took(ranMs(each)) })),
    { key: 'began', time: clockMinute(fromMs), mark: sign, title: own('checks.beganWaiting'), detail: { text: check.words, face: 'command' } },
  ];
}

interface CheckAreaProps {
  monitor: Monitor;
  checks: CheckRecord;
  board: CheckBoard;
  sessions: readonly SessionFacts[];
  isDim: boolean;
  /** `null` while the area shows what it shows by itself. */
  onClose: (() => void) | null;
  onOpen: () => void;
}

function Frame({ of: { session }, second, isDim, onClose, onOpen, children }: { of: SessionFacts; second: ReactNode; children: ReactNode } & Pick<CheckAreaProps, 'isDim' | 'onClose' | 'onOpen'>) {
  const own = useTranslations('thisComputer');
  const dim = isDim ? 'opacity-(--opacity-stale)' : undefined;
  return (
    <>
      <AreaHead sign={<span className={cn('flex', dim)}><SessionTile number={session.number} hue={session.hue} size={24} /></span>} title={<span title={session.name} className={dim}>{session.name}</span>} second={<span className={cn('block', dim)}>{second}</span>}
        actions={(
          <>
            {onClose ? <CloseButton label={own('glance.close')} data-testid="check-close" onClick={onClose} /> : null}
            <Button size="sm" variant="primary" data-testid="check-open-session" onClick={onOpen}>{own('openSession')}</Button>
          </>
        )} />
      <div className={cn('flex min-h-0 flex-1 flex-col', dim)}><AreaBody>{children}</AreaBody></div>
    </>
  );
}

function RunningArea({ row, monitor, checks, board, sessions, ...frame }: CheckAreaProps & { row: Runs }) {
  const own = useTranslations('thisComputer');
  const t = useTranslations('thisComputer.checks');
  const since = useSince();
  const took = useTookWords();
  const { nowMs } = monitor;
  const { of, check } = row;
  const kind = own(`kind.${check.kind}`);
  const did = useDid(monitor, checks, of.session, row);
  const meanwhile = useMeanwhile(board, checks, sessions, row, nowMs);
  const last = lastTimeOf(check, checks.get(of.session.key));
  if (check.isWaiting) {
    return (
      <Frame of={of} second={t('waitsFor', { kind, age: since(waitsFrom(check), nowMs) })} {...frame}>
        <FeedCard hasHead testId="check-meanwhile" label={t('whileWaiting')} events={meanwhile} />
        {did.length > 0 ? <FeedCard hasHead testId="check-did" label={t('before')} events={did} /> : null}
      </Frame>
    );
  }
  const waitedMs = waitedMsOf(check);
  return (
    <Frame of={of} second={isIdle(check, nowMs) ? <span className="text-[color:var(--color-status-warning)]">{t('idle', { age: since(check.idleFromMs!, nowMs) })}</span> : t('isRunning', { kind })} {...frame}>
      <Card label={t('thisCheck')} testId="check-facts">
        <FactList facts={[
          { name: t('command'), value: <Command words={check.words} /> },
          { name: t('started'), value: clockMinute(beganOf(check)) },
          ...(check.processStartedAtMs === null ? [] : [{ name: t('waited'), value: !hasWaited(check) ? t('noWait') : <>{since(0, waitedMs)}<Aside>{t('from', { time: clockMinute(check.waitedFromMs!) })}</Aside></> }]),
          ...(check.memoryBytes === null ? [] : [{ name: t('memory'), value: `${gigabytes(check.memoryBytes).toFixed(1)} GB` }]),
          ...(last === null ? [] : [{ name: t('lastTime'), value: <>{took(ranMs(last))}<Aside>{t('passedAt', { time: clockMinute(last.endedAtMs) })}</Aside></> }]),
        ]} />
      </Card>
      {did.length > 0 ? <FeedCard hasHead testId="check-did" label={t('did')} events={did} /> : null}
    </Frame>
  );
}

function EndedArea({ row: { of, check, changed }, monitor, checks, board: _board, sessions: _sessions, ...frame }: CheckAreaProps & { row: Ended }) {
  const own = useTranslations('thisComputer');
  const t = useTranslations('thisComputer.checks');
  const took = useTookWords();
  const { nowMs } = monitor;
  const did = useDid(monitor, checks, of.session, null);
  const { outcome, waitedMs, beganAtMs, endedAtMs, words, kind } = check;
  return (
    <Frame of={of} {...frame} second={<span className={cn(outcome === 'failed' && 'text-[color:var(--color-danger-text-strong)]')}>{t('hasEnded', { kind: own(`kind.${kind}`), outcome: t(`outcome.${outcome}`), time: clockMinute(endedAtMs) })}</span>}>
      <Card label={t('thisCheck')} testId="check-facts">
        <FactList facts={[
          { name: t('result'), value: <><Outcome outcome={outcome} />{outcome === 'ended' ? <Aside>{t('unknown')}</Aside> : null}</> },
          // What nobody saw run may have waited within its time.
          { name: t(waitedMs === null ? 'took' : 'ran'), value: <>{took(ranMs(check))}<Aside>{clockMinute(beganAtMs)}–{clockMinute(endedAtMs)}</Aside></> },
          ...(waitedMs === null ? [] : [{ name: t('waited'), value: waitedMs < WAITS_FROM_MS ? t('noWait') : took(waitedMs) }]),
          { name: t('command'), value: <Command words={words} /> },
        ]} />
      </Card>
      <Card label={t('after')} testId="check-after">
        <FactList facts={[
          { name: t('session'), value: <SessionNow of={of} nowMs={nowMs} /> },
          { name: t('filesRow'), value: changed.length === 0 ? t('noFiles') : <span className="flex min-w-0 items-center gap-2"><ChangedFiles files={changed} /></span> },
        ]} />
      </Card>
      {did.length > 0 ? <FeedCard hasHead testId="check-did" label={t('did')} events={did} /> : null}
    </Frame>
  );
}

function PlainArea({ of, monitor, checks, board: _board, sessions: _sessions, ...frame }: CheckAreaProps & { of: SessionFacts }) {
  const t = useTranslations('thisComputer.checks');
  const did = useDid(monitor, checks, of.session, null);
  return (
    <Frame of={of} second={<SessionNow of={of} nowMs={monitor.nowMs} />} {...frame}>
      {did.length > 0 ? <FeedCard hasHead testId="check-did" label={t('did')} events={did} /> : null}
    </Frame>
  );
}

/** The check that is open, what it waited for and what its session did. */
export function CheckArea({ row, ...props }: CheckAreaProps & { row: Runs | Ended | SessionFacts }) {
  if (!('check' in row)) return <PlainArea of={row} {...props} />;
  const ended = isEnded(row) ? row : row.over;
  return ended ? <EndedArea row={ended} {...props} /> : <RunningArea row={row as Runs} {...props} />;
}
