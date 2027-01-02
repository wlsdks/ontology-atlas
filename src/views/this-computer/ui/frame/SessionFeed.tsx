import { FileText, GitCommitHorizontal, Pencil, Terminal, Wrench } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import type { HeldHands } from '@/shared/lib/work-status/signals/step-trail';
import { useAgeWords, type CheckOutcome, type CheckRecord, type MonitorSession } from '@/widgets/work-monitor';

import { clockMinute } from '../../model/clock';
import { deedsOf, type Deed } from '../../model/session-feed';
import { stepsOf, type StepDoes } from '../../model/steps';
import { Feed, type FeedEvent } from './Feed';
import { OutcomeMark } from './OutcomeMark';

const ICON: Record<StepDoes, typeof Terminal> = { command: Terminal, change: Pencil, read: FileText, other: Wrench };
const HOUR_MS = 60 * 60_000;

/** How long something took, to the second while under an hour. */
export function useTookWords(): (ms: number) => string {
  const t = useTranslations('thisComputer.glance');
  const words = useAgeWords();
  return ms => (ms < 60_000 || ms >= HOUR_MS ? words(stepAgeOf(0, ms, 'active').text) : t('took', { minutes: Math.floor(ms / 60_000), seconds: Math.floor((ms % 60_000) / 1000) }));
}

/** What every feed says of a command that is over, so that one never reads two ways. */
export function useEndedWords(): (kind: string, outcome: CheckOutcome) => Pick<FeedEvent, 'title' | 'tone' | 'mark'> {
  const t = useTranslations('thisComputer.glance');
  return (kind, outcome) => ({ title: t(outcome, { kind }), tone: outcome === 'failed' ? 'failed' : 'plain', mark: <OutcomeMark outcome={outcome} className="size-4" /> });
}

/** What a feed says of each deed of a session, the newest first. */
export function useDeedWords(nowMs: number): (deed: Deed, index: number) => FeedEvent {
  const t = useTranslations('thisComputer');
  const work = useTranslations('workStatus');
  const words = useAgeWords();
  const took = useTookWords();
  const ended = useEndedWords();
  return (deed, index) => {
    if (deed.does === 'commit') return { key: deed.key, time: clockMinute(deed.commit.atMs), mark: <GitCommitHorizontal className="size-4" strokeWidth={1.6} />, title: t('glance.commit'), detail: { text: deed.commit.subject, face: 'words' } };
    const { key, does, more, newest: { step, asked, going, overAtMs } } = deed;
    const { line, startedAtMs, failed, tool } = step;
    const Icon = ICON[does];
    const isScript = line.scriptLines !== null;
    const text = isScript ? (line.description ?? work('row.script', { count: line.scriptLines ?? 0 })) : line.words.join(' ') || (line.description ?? '');
    const kind = line.kind === null ? null : t(`kind.${line.kind}`);
    const name = does === 'command' ? (kind ?? t('glance.command')) : does === 'other' ? tool : t(does === 'change' ? 'glance.changedFile' : 'glance.readFile');
    const beganAtMs = going === null ? startedAtMs : going.is === 'over' ? going.beganAtMs : going.sinceMs;
    const lastedMs = overAtMs === null ? null : overAtMs - beganAtMs;
    const runs = lastedMs === null && !asked;
    const told: Pick<FeedEvent, 'title' | 'tone' | 'mark'> = { title: name, mark: <Icon className="size-4" strokeWidth={1.6} /> };
    const title = asked ? { title: work('timeline.wait'), tone: 'waits' as const }
      : going?.is === 'waits' ? { title: t('glance.waitsTurn', { kind: name }) }
      : runs ? (does === 'command' ? { title: t('glance.running', { kind: name }) } : {})
      : failed || does === 'command' ? ended(name, going?.is === 'over' ? going.outcome : failed ? 'failed' : 'ended') : {};
    return {
      key,
      time: overAtMs !== null ? clockMinute(overAtMs) : index === 0 ? t('glance.now') : '',
      ...told,
      ...title,
      detail: text ? { text, face: isScript ? 'words' : does === 'change' || (does === 'read' && tool === 'Read') ? 'file' : 'command', after: more > 0 ? t('glance.andMore', { count: more }) : undefined } : undefined,
      took: runs ? work('age.for', { age: words(stepAgeOf(beganAtMs, nowMs, 'active').text) }) : does === 'command' && lastedMs !== null && lastedMs >= 1000 ? took(lastedMs) : undefined,
    };
  };
}

interface SessionFeedProps {
  session: MonitorSession;
  hands: HeldHands;
  checks: CheckRecord;
  /** The time of the reading, `monitor.nowMs`. */
  nowMs: number;
  /** How many events at most. */
  most: number;
}

/** What one session did, newest first, for a `Card`. Nothing when it is not known to have done anything. */
export function SessionFeed({ session, hands, checks, nowMs, most }: SessionFeedProps) {
  const t = useTranslations('thisComputer.glance');
  const deeds = useMemo(() => deedsOf(stepsOf([session], hands, checks), most), [session, hands, checks, most]);
  const eventOf = useDeedWords(nowMs);
  return deeds.length === 0 ? null : <Feed label={t('did')} events={deeds.map(eventOf)} />;
}
