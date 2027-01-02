import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { TaskEnd, WhileClosed } from '@/shared/contract/task-asks';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { hasEnded, useAgeWords } from '@/widgets/work-monitor';

import { askedOnScreen } from '../../../model/while-closed/asked-on-screen';
import { inNeed, meanwhileNow } from '../../../model/while-closed/meanwhile-now';
import { AXIS_PX, barsOf, ticksOf } from '../../../model/while-closed/time-axis';
import type { NotAsked } from '../../../model/work/asked-steps';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { workDesk } from '../desk';
import { sendToAgent } from '../left/send-to-agent';
import type { RowStandings } from '../list/use-row-standings';
import type { TaskRow } from '../open/use-what-is-open';
import { MeanwhileCard, type MeanwhileAct } from './MeanwhileCard';

/** More than these stand in one line each. */
const MOST_TALL = 5;
const MINUTE_MS = 60_000;

export interface WhileClosedStageProps {
  of: WhileClosed;
  rows: readonly TaskRow[];
  standings: Pick<RowStandings, 'standsOf' | 'waits' | 'ends'>;
  nameOf: (row: TaskRow) => string;
  changesOf: (row: TaskRow) => TaskChangesRead | null;
  nowMs: number;
  onOpen: (row: TaskRow, act: Exclude<MeanwhileAct, 'goOn'>) => void;
}

function lastWordsOf(end: TaskEnd | undefined): string | null {
  const told = end?.came.told;
  if (told?.kind === 'words') return told.text;
  return told?.kind === 'report' && told.report.did.kind === 'told' ? told.report.did.lines.map(({ text }) => text).join('\n') : null;
}

/** What every agent did while Atlas was closed, along that time, whoever needs the person first. */
export function WhileClosedStage({ of: { closedAt, openedAt, tasks }, rows, standings, nameOf, changesOf, nowMs, onOpen }: WhileClosedStageProps) {
  const t = useTranslations('workStatus.whileClosed');
  const ageWords = useAgeWords();
  const clock = useClockTime(nowMs);
  const [goingOn, setGoingOn] = useState<Readonly<Record<string, 'sending' | NotAsked>>>({});
  const span = { fromMs: Date.parse(closedAt), toMs: Date.parse(openedAt) };

  const cards = tasks.flatMap((meanwhile) => {
    const row = rows.find(({ key }) => key === meanwhile.task);
    if (!row) return [];
    const now = meanwhileNow(meanwhile.did, { stands: standings.standsOf(row), isWaiting: standings.waits(row), isOver: hasEnded(row.task) });
    return [{ row, now, meanwhile }];
  });
  // Settled as the page opens, so that no card moves away from under a press.
  const [order] = useState(() => [...cards].sort((one, other) => inNeed(one.now, other.now)).map(({ row }) => row.key));
  const placeOf = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  cards.sort((one, other) => placeOf(one.row.key) - placeOf(other.row.key));
  const firstWaiting = cards.find(({ now }) => now.is === 'waits')?.row.key;

  const goOn = async ({ key, task }: TaskRow) => {
    setGoingOn((before) => ({ ...before, [key]: 'sending' }));
    const why = await sendToAgent(task, t('goOnWords'), (words) => workDesk.continueTask(key, words));
    setGoingOn(({ [key]: _sent, ...others }) => (why === null ? others : { ...others, [key]: why }));
  };

  return (
    <section aria-label={t('tab')} data-testid="while-closed" className="@container/while-closed min-h-0 flex-1 overflow-y-auto">
      <div className="grid gap-2 px-7 pt-7 pb-8">
        <div className="grid items-end gap-x-6 gap-y-2 px-6 pb-1.5 @min-[56rem]/while-closed:grid-cols-[minmax(0,1fr)_34rem_8.25rem]">
          <h2 className="text-display leading-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('title', { age: ageWords(stepAgeOf(span.fromMs, span.toMs, 'active').text) })}</h2>
          <div data-testid="while-closed-axis" className="relative h-5 whitespace-nowrap text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">
            <span className="absolute left-0">{t('closedAt', { time: clock(span.fromMs) })}</span>
            {ticksOf(span, -new Date(span.fromMs).getTimezoneOffset() * MINUTE_MS).map(({ atMs, px }) => <span key={atMs} className="absolute" style={{ left: px }}>{clock(atMs)}</span>)}
            <span className="absolute" style={{ left: AXIS_PX }}>{t('openedAt', { time: clock(span.toMs) })}</span>
          </div>
        </div>
        <ul className="grid gap-2">
          {cards.map(({ row, now, meanwhile }) => {
            const changes = changesOf(row);
            const hasFiles = changes?.kind === 'read' && changes.files.length > 0;
            const act: MeanwhileAct | null = now.is === 'waits' ? 'answer' : now.is === 'works' ? null : now.is === 'finished' ? (hasFiles ? 'see' : 'open') : row.task.canContinue || !hasEnded(row.task) ? 'goOn' : 'open';
            const sent = goingOn[row.key];
            return (
              <MeanwhileCard
                key={row.key}
                name={nameOf(row)}
                program={row.task.program}
                now={now}
                act={act}
                isFirst={row.key === firstWaiting}
                isLow={cards.length > MOST_TALL}
                bars={barsOf(meanwhile.worked, span)}
                screen={meanwhile.did.kind === 'asks' ? askedOnScreen(meanwhile.did.screen) : null}
                words={now.is === 'works' ? null : lastWordsOf(standings.ends.get(row.key))}
                changes={changes}
                isBusy={sent === 'sending'}
                trouble={sent === undefined || sent === 'sending' ? null : sent}
                clock={clock}
                onAct={() => (act === 'goOn' ? void goOn(row) : act && onOpen(row, act))}
              />
            );
          })}
        </ul>
      </div>
    </section>
  );
}
