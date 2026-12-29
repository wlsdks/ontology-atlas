import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { TicketRow } from '@/shared/contract/tickets';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { LiveStepLine } from '@/shared/ui/step-line/step-line';

import { doingNow } from '../../model/doing-now';
import type { StepOfTicket } from '../../model/steps-of-ticket';
import { WorksArc } from '../TicketMarks';
import { useSince } from '../use-since';

/** `for`: since when a step runs. `now.still`: since when nothing did. */
function Since({ says, sinceMs }: { says: 'for' | 'now.still'; sinceMs: number }) {
  const t = useTranslations('tickets');
  return <span className="flex-none text-body tabular-nums text-[color:var(--color-text-tertiary)]">{t(says, { time: useSince(sinceMs) })}</span>;
}

/** What the agent of a ticket does this moment, beside the ticket's state: a step once it takes a while, so that the line does not flicker through short ones, or how long nothing has happened. Only a step that runs turns the arc. */
export function NowLine({ row, steps }: { row: TicketRow; steps: readonly StepOfTicket[] }) {
  const t = useTranslations('tickets.now');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const { now, nextAtMs } = doingNow(row, steps, Math.max(nowMs, steps[0]?.step.startedAtMs ?? 0));
  useTimeout(() => setNowMs(Date.now()), nextAtMs === null ? null : { at: nextAtMs });
  if (!now) return null;
  const step = now.kind === 'runs' ? now.step : null;
  return (
    <span data-testid="ticket-now" data-now={now.kind} className="flex min-w-0 items-center gap-2.5 pl-2">
      {step ? (
        <span key={step.startedAtMs} className="motion-swap-in flex min-w-0 items-center gap-2.5">
          <WorksArc />
          <span className="flex-none">{t(step.line.kind ?? 'runs')}</span>
          <span className="min-w-0 max-w-[48rem] flex-initial"><LiveStepLine step={step} room={90} ink="secondary" codeClass="font-mono text-code" /></span>
          <Since says="for" sinceMs={step.startedAtMs} />
        </span>
      ) : now.kind === 'still' ? <Since key={now.sinceMs} says="now.still" sinceMs={now.sinceMs} /> : null}
    </span>
  );
}
