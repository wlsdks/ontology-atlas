import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { WORK_STEPS, type StepStands, type WorkStep } from '../../../model/board/work-steps';

/** Who the step now waits for: the person, an agent at work, or nobody. */
export type StepTone = 'waits' | 'works' | 'rests';

const NOW_INK: Record<StepTone, string> = {
  waits: 'text-[color:var(--color-status-warning)]',
  works: 'text-[color:var(--terminal-blue)]',
  rests: 'text-[color:var(--color-text-secondary)]',
};

const Mark = ({ stands, tone }: { stands: StepStands; tone: StepTone }) => (
  <svg aria-hidden width="26" height="26" viewBox="0 0 26 26" fill="none" className={cn('flex-none', stands === 'now' ? NOW_INK[tone] : stands === 'done' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-border-strong)]')}>
    {stands === 'done' ? (
      <>
        <circle cx="13" cy="13" r="12" fill="currentColor" />
        <path d="m8 13 3.600 3.800 6.600-7.400" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="stroke-[color:var(--color-text-on-accent)]" />
      </>
    ) : (
      <>
        <circle cx="13" cy="13" r="11" stroke="currentColor" strokeWidth={stands === 'now' ? 2.5 : 2} />
        {stands === 'now' ? <circle cx="13" cy="13" r="5" fill="currentColor" /> : null}
      </>
    )}
  </svg>
);

/** How far a work has come: begun, changed, pushed where it can be, merged. */
export function WorkStepsLine({ steps, tone, notes }: { steps: Partial<Record<WorkStep, StepStands>>; tone: StepTone; notes: Partial<Record<WorkStep, ReactNode>> }) {
  const t = useTranslations('workStatus.board');
  const shown = WORK_STEPS.filter((step) => steps[step] !== undefined);
  return (
    <ol data-testid="board-steps" className="flex">
      {shown.map((step, place) => {
        const stands = steps[step]!;
        const next = shown[place + 1];
        return (
          <li key={step} data-step={step} data-stands={stands} aria-current={stands === 'now' ? 'step' : undefined} className={next ? 'min-w-0 flex-1' : 'w-20 flex-none'}>
            <span className="flex items-center gap-2.5 pr-2.5">
              <Mark stands={stands} tone={tone} />
              {next ? <span aria-hidden className={cn('h-0.5 flex-1 rounded-micro', steps[next] === 'ahead' ? 'bg-[color:var(--color-border-strong)]' : 'bg-[color:var(--color-text-secondary)]')} /> : null}
            </span>
            <span className={cn('mt-2.5 block truncate text-body-lg leading-body-lg', stands === 'now' && 'font-[var(--font-weight-emphasis)]', stands === 'ahead' ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-primary)]')}>{t(`step.${step}`)}</span>
            <span className={cn('block min-h-5 truncate text-body leading-body tabular-nums', step === 'push' && stands === 'now' && tone === 'waits' ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]')}>{notes[step]}</span>
          </li>
        );
      })}
    </ol>
  );
}
