import { FileText, Pencil, Terminal, Wrench } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import type { HeldHands } from '@/shared/lib/work-status/signals/step-trail';
import { useAgeWords, type MonitorSession } from '@/widgets/work-monitor';

import { clockMinute } from '../../model/clock';
import { deedsOf, type Deed } from '../../model/session-feed';
import { stepsOf, type StepDoes } from '../../model/steps';
import { Feed, type FeedEvent } from './Feed';

const ICON: Record<StepDoes, typeof Terminal> = { command: Terminal, change: Pencil, read: FileText, other: Wrench };
const HOUR_MS = 60 * 60_000;

/** How long something took, to the second while under an hour. */
export function useTookWords(): (ms: number) => string {
  const t = useTranslations('thisComputer.glance');
  const words = useAgeWords();
  return ms => (ms < 60_000 || ms >= HOUR_MS ? words(stepAgeOf(0, ms, 'active').text) : t('took', { minutes: Math.floor(ms / 60_000), seconds: Math.floor((ms % 60_000) / 1000) }));
}

function useDeedWords(nowMs: number): (deed: Deed) => FeedEvent {
  const t = useTranslations('thisComputer');
  const work = useTranslations('workStatus');
  const words = useAgeWords();
  const took = useTookWords();
  return ({ key, does, more, newest: { step, asked } }) => {
    const { line, startedAtMs, endedAtMs, failed, tool } = step;
    const Icon = ICON[does];
    const isScript = line.scriptLines !== null;
    const text = isScript ? (line.description ?? work('row.script', { count: line.scriptLines ?? 0 })) : line.words.join(' ') || (line.description ?? '');
    const kind = line.kind === null ? null : t(`kind.${line.kind}`);
    const name = does === 'command' ? (kind ?? t('glance.command')) : does === 'other' ? tool : t(does === 'change' ? 'glance.changedFile' : 'glance.readFile');
    const lastedMs = endedAtMs === null ? null : endedAtMs - startedAtMs;
    const runs = lastedMs === null && !asked;
    return {
      key,
      time: runs ? t('glance.now') : clockMinute(startedAtMs),
      mark: <Icon className="size-4" strokeWidth={1.6} />,
      title: failed ? t('glance.failed', { kind: name }) : asked ? work('timeline.wait') : name,
      tone: failed ? 'failed' : asked ? 'waits' : 'plain',
      detail: text ? { text, face: isScript ? 'words' : does === 'change' || (does === 'read' && tool === 'Read') ? 'file' : 'command', after: more > 0 ? t('glance.andMore', { count: more }) : undefined } : undefined,
      took: runs ? work('age.for', { age: words(stepAgeOf(startedAtMs, nowMs, 'active').text) }) : does === 'command' && lastedMs !== null && lastedMs >= 1000 ? took(lastedMs) : undefined,
    };
  };
}

interface SessionFeedProps {
  session: MonitorSession;
  hands: HeldHands;
  /** The time of the reading, `monitor.nowMs`. */
  nowMs: number;
  /** How many events at most. */
  most: number;
}

/** What one session did, newest first, for a `Card`. Nothing when no step of it is held. */
export function SessionFeed({ session, hands, nowMs, most }: SessionFeedProps) {
  const t = useTranslations('thisComputer.glance');
  const deeds = useMemo(() => deedsOf(stepsOf([session], hands), most), [session, hands, most]);
  const eventOf = useDeedWords(nowMs);
  return deeds.length === 0 ? null : <Feed label={t('did')} events={deeds.map(eventOf)} />;
}
