import { useRef } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { StepLine } from '@/shared/ui/step-line/step-line';

import type { StepOfTicket } from '../../model/steps-of-ticket';
import { WorksArc } from '../TicketMarks';

const SHOWN = 6;
/** A step that took less is not worth a number. */
const WORTH_SAYING_MS = 1_000;
const QUIET = 'text-body tabular-nums text-[color:var(--color-text-tertiary)]';

function Took({ step }: { step: StepOfTicket['step'] }) {
  const t = useTranslations('workStatus');
  if (step.endedAtMs === null) return <WorksArc />;
  if (step.failed) return <span className="text-[color:var(--color-danger-text)]">{t('row.stepFailed')}</span>;
  const tookMs = step.endedAtMs - step.startedAtMs;
  if (tookMs < WORTH_SAYING_MS) return null;
  const { text } = stepAgeOf(0, tookMs, 'active');
  return <>{t(text.key, text.values)}</>;
}

/** What the agent of a ticket did last, the newest first. A new step pushes the others down. */
export function LastSteps({ steps }: { steps: readonly StepOfTicket[] }) {
  const t = useTranslations('workStatus.side');
  const format = useFormatter();
  const list = useRef<HTMLUListElement>(null);
  const shown = steps.slice(0, SHOWN);
  useRowGlide(list, shown.map(({ key }) => key).join('\n'));
  if (shown.length === 0) return null;
  return (
    <section aria-labelledby="ticket-steps" className="mt-6">
      <h3 id="ticket-steps" className="mb-2 text-title leading-title font-[var(--font-weight-emphasis)]">{t('steps')}</h3>
      <ul ref={list} data-testid="ticket-steps">
        {shown.map(({ key, step }) => (
          <li key={key} data-glide={key} className="motion-swap-in grid h-9 grid-cols-[4.5rem_minmax(0,1fr)_4rem] items-center gap-x-4 border-t border-[color:var(--color-border-soft)] text-body-lg leading-body-lg">
            <span className={QUIET}>{format.dateTime(step.startedAtMs, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })}</span>
            <StepLine step={step} room={120} ink="secondary" codeClass="font-mono text-code" />
            <span className={cn('flex justify-end', QUIET)}><Took step={step} /></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
