import { GitCommitHorizontal, Monitor as Screen, Plug } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';
import { SessionTile, type MonitorSession } from '@/widgets/work-monitor';

import type { Unit } from '../../model/chart-choice';
import { clockMinute } from '../../model/clock';
import type { Happened, OnNow } from '../../model/happened';
import type { Story } from '../../model/story';
import { AreaBody, AreaHead, Card, FeedCard } from '../frame/AreaParts';
import { QUIET } from '../frame/Box';
import { Feed, type FeedEvent } from '../frame/Feed';
import { useEndedWords, useTookWords } from '../frame/SessionFeed';
import { useSince } from './SessionRows';

const GOING_SHOWN = 5;
const SIGN = { 'aria-hidden': true, className: 'size-4', strokeWidth: 1.6 } as const;
const tileOf = ({ number, hue }: MonitorSession) => <SessionTile number={number} hue={hue} size={20} />;

interface HappenedAreaProps {
  story: Story;
  unit: Unit;
  minutes: 5 | 15;
  nowMs: number;
  /** The sessions that ended lately, where nobody is at work. */
  ended: readonly MonitorSession[];
  onSession: (key: string, atMs: number) => void;
  /** `null` where no chart shows a moment. */
  onMoment: ((atMs: number) => void) | null;
  onPort: (port: number) => void;
  /** To a session in Work, also one that ended. */
  onOpen: (key: string) => void;
}

/** What goes on now, and under it what came to an end in the last minutes. */
export function HappenedArea({ story, unit, minutes, nowMs, ended: over, onSession, onMoment, onPort, onOpen }: HappenedAreaProps) {
  const t = useTranslations('thisComputer');
  const own = useTranslations('thisComputer.glance');
  const work = useTranslations('workStatus');
  const port = useTranslations('thisComputer.ports');
  const since = useSince();
  const took = useTookWords();
  const ended = useEndedWords();
  const { going, happened } = story;
  const command = (line: { words: readonly string[] }): FeedEvent['detail'] => ({ text: line.words.join(' '), face: 'command' });

  const goingEvent = (event: OnNow, index: number): FeedEvent => {
    const { key, session, sinceMs } = event;
    return {
      key, time: index === 0 ? own('now') : '', mark: tileOf(session), took: work('age.for', { age: since(sinceMs, nowMs) }), onPress: () => onSession(session.key, sinceMs),
      ...(event.is === 'waits' ? { title: work('timeline.wait'), tone: 'waits', detail: { text: session.name, face: 'words' } } : { title: own(event.is === 'queued' ? 'waitsTurn' : 'running', { kind: t(`kind.${event.kind}`) }), detail: command(event.step.line) }),
    };
  };
  const happenedEvent = (event: Happened): FeedEvent => {
    const { key, atMs } = event;
    const base = { key, time: clockMinute(atMs) };
    const by = (session: MonitorSession) => ({ ...base, mark: tileOf(session), onPress: () => onSession(session.key, atMs) });
    switch (event.is) {
      case 'ended': {
        const { step, going } = event.did;
        const over = going?.is === 'over' ? going : { beganAtMs: step.startedAtMs, outcome: step.failed ? 'failed' as const : 'ended' as const };
        const lastedMs = atMs - over.beganAtMs;
        const kind = step.line.kind === null ? own('command') : t(`kind.${step.line.kind}`);
        return { ...by(event.session), ...ended(kind, over.outcome), detail: command(step.line), took: lastedMs < 1000 ? undefined : took(lastedMs) };
      }
      case 'changed':
        return { ...by(event.session), title: own('changedFile'), detail: { text: event.file, face: 'file', after: event.more > 0 ? own('andMore', { count: event.more }) : undefined } };
      case 'commit':
        return { ...(event.session ? by(event.session) : { ...base, mark: <GitCommitHorizontal {...SIGN} /> }), title: own('commit'), detail: { text: event.subject, face: 'words' } };
      case 'quiet':
        return { ...by(event.session), title: own('wentQuiet'), detail: { text: event.session.name, face: 'words' } };
      case 'server':
      case 'serverEnded': {
        const { ports, folder, script, name } = event.line;
        // Seen neither listening nor gone for more than a minute: when it ended is known no better.
        const from = event.is === 'serverEnded' ? clockMinute(event.fromMs) : base.time;
        const between = from === base.time ? undefined : port('between', { from, to: base.time });
        const where = [folder, script ?? name].filter((part) => part !== null).join('/');
        return { ...base, mark: <Plug {...SIGN} />, title: <>{own(event.is === 'server' ? 'serverStarted' : 'serverStopped')} <span className="ml-1 font-terminal text-terminal">{ports[0]}</span></>, detail: where ? { text: where, face: 'command', after: between } : between === undefined ? undefined : { text: between, face: 'words' }, onPress: () => onPort(ports[0]!) };
      }
      case 'high': {
        const { moment, holder } = event.high;
        return {
          ...base, mark: <Screen {...SIGN} />, title: own('high', { measure: work(`timeline.${unit}`), value: moment.value.toFixed(1), unit }), onPress: onMoment ? () => onMoment(atMs) : undefined,
          detail: event.kind && holder ? { text: own('highWhile', { number: holder.number, kind: t(`kind.${event.kind}`) }), face: 'words' } : undefined,
        };
      }
    }
  };
  const more = going.length - GOING_SHOWN;
  return (
    <>
      <AreaHead title={own('happened', { minutes })} />
      <AreaBody>
        {going.length === 0 ? null : (
          <Card testId="computer-going">
            <Feed label={own('now')} events={[...going.slice(0, GOING_SHOWN).map(goingEvent), ...(more > 0 ? [{ key: 'more', time: '', mark: null, title: <span className={QUIET}>{t('morePrograms', { count: more })}</span> }] : [])]} />
          </Card>
        )}
        {happened.length > 0 ? <FeedCard testId="computer-happened" label={own('happened', { minutes })} events={happened.map(happenedEvent)} />
          : going.length === 0 ? <p data-testid="computer-nothing-happened" className={`${QUIET} px-4.5`}>{own('nothingHappened', { minutes })}</p> : null}
        {over.length === 0 ? null : (
          <Card label={own('endedLately')} testId="computer-ended">
            <ul>
              {over.map((session) => (
                <li key={session.key} className="flex h-12 items-center gap-3">
                  <SessionTile number={session.number} hue={session.hue} size={20} />
                  <span title={session.name} className="min-w-0 truncate text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{session.name}</span>
                  <span className={`ml-auto flex-none ${QUIET}`}>{own('endedAgo', { age: since(session.endedAtMs!, nowMs) })}</span>
                  <Button size="xs" variant="fill" aria-label={`${t('openSession')}: ${session.name}`} onClick={() => onOpen(session.key)}>{t('openSession')}</Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </AreaBody>
    </>
  );
}
