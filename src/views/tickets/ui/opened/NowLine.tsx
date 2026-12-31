import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { TicketRow } from '@/shared/contract/tickets';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

import { doingNow } from '../../model/doing-now';
import type { StepOfTicket } from '../../model/steps-of-ticket';
import { standingOf } from '@/shared/lib/tickets/ticket-standing';
import { StandingMark, standingTime } from '../Standing';
import { WorksArc } from '../TicketMarks';
import { useSince } from '../use-since';
import type { TicketWords } from '../use-ticket-words';

const SECONDARY = 'flex-none tabular-nums text-[color:var(--color-text-secondary)]';

const PauseMark = () => <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" strokeWidth="2.4" strokeLinecap="round" className="flex-none stroke-[color:var(--color-text-secondary)]"><path d="M5 3v10M11 3v10" /></svg>;

const RunsFor = ({ sinceMs }: { sinceMs: number }) => <span className={SECONDARY}>{useTranslations('tickets')('for', { time: useSince(sinceMs) })}</span>;
const StillFor = ({ sinceMs }: { sinceMs: number }) => <>{useTranslations('tickets.now')('still', { time: useSince(sinceMs) })}</>;

function Line({ kind, mark, time, children }: { kind: string; mark: ReactNode; time?: ReactNode; children: ReactNode }) {
  return (
    <span data-testid="ticket-now" data-now={kind} className="motion-swap-in flex min-w-0 items-center gap-2">
      {mark}
      <span className="min-w-0 truncate">{children}</span>
      {time}
    </span>
  );
}

/** What a ticket's agent does this moment: a step once it takes a while, so that the line does not flicker through short ones, or how long nothing has happened; else the ticket's state. Only a step that runs turns the arc. */
function Now({ row, steps, words }: { row: TicketRow; steps: readonly StepOfTicket[]; words: TicketWords }) {
  const t = useTranslations('tickets');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const { now, nextAtMs } = doingNow(row, steps, Math.max(nowMs, steps[0]?.step.startedAtMs ?? 0));
  useTimeout(() => setNowMs(Date.now()), nextAtMs === null ? null : { at: nextAtMs });
  const standing = standingOf(row);
  if (standing === 'works' && now?.kind === 'runs') {
    const { line, startedAtMs } = now.step;
    return <Line key={startedAtMs} kind="runs" mark={<WorksArc />} time={<RunsFor sinceMs={startedAtMs} />}>{t(`now.${line.kind ?? 'runs'}`)}</Line>;
  }
  if (standing === 'works' && now?.kind === 'still') return <Line key={now.sinceMs} kind="still" mark={<PauseMark />}><StillFor sinceMs={now.sinceMs} /></Line>;
  // How long a ticket at work goes on is said at the end of the line.
  return <Line key={standing} kind="stands" mark={<StandingMark standing={standing} />} time={standing === 'works' ? null : <span className={SECONDARY}>{standingTime(row, words)}</span>}>{t(`standing.${standing}`)}</Line>;
}

const GOES_ON: ReadonlySet<string> = new Set(['works', 'waits', 'rests']);

/** The line under a ticket's title: what goes on now, and since when the work does. */
export function NowLine({ row, steps, words }: { row: TicketRow; steps: readonly StepOfTicket[]; words: TicketWords }) {
  const t = useTranslations('tickets');
  return (
    <div data-testid="ticket-standing" className="mt-2 flex min-h-6 min-w-0 flex-wrap items-center gap-x-5.5 text-body-lg leading-body-lg">
      <Now row={row} steps={steps} words={words} />
      {row.beganAt && GOES_ON.has(standingOf(row)) ? <span className="flex-none tabular-nums text-[color:var(--color-text-tertiary)]">{t('started', { time: words.span(row.beganAt) })}</span> : null}
    </div>
  );
}
