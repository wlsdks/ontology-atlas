import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { AgentStep } from '@/shared/lib/work-status/tauri-work-status';
import { RUN_CLOCK_SPAN_S, stepAgeOf } from '@/shared/lib/work-status/signals/step-age';

import type { StepTrailState } from '../../../model/monitor-view';
import { stepsKnownFromMs } from '../../../model/steps-known';
import type { ListRow } from '../../sessions/list-layout';
import { heldInPlace, openedSteps, type OpenedStep } from '../../sessions/opened-facts';
import { StepLine, type StepOnLine } from '../../sessions/StepLine';
import { useAgeWords } from '../../sessions/use-age';
import { useFrozen } from '../../sessions/use-frozen';
import { FOCUS_CLASS } from '../work-classes';

/** Enough to see what it was at; the whole list is a press away. */
const SHOWN = 5;
/** A step is told how long it took once that is worth knowing. */
const TOOK_FROM_MS = 60_000;
const PRESS_CLASS = cn('h-7 rounded-chip text-body leading-body tabular-nums text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS);

const clockTime = (atMs: number) => new Date(atMs).toTimeString().slice(0, 5);

function Part({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="flex h-7 items-center justify-between gap-4">
        <h4 className="text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h4>
        {aside}
      </div>
      {children}
    </section>
  );
}

function StepRow({ step, letters, children }: { step: StepOnLine; letters: number; children?: ReactNode }) {
  return (
    <li data-testid="monitor-opened-step" className="grid h-7 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-4 text-body leading-body">
      <span className="tabular-nums text-[color:var(--color-text-secondary)]">{clockTime(step.startedAtMs)}</span>
      {step.line.description ? <span title={step.line.full ?? step.line.words.join(' ')} className={cn('truncate', step.failed ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-secondary)]')}>{step.line.description}</span> : <StepLine step={step} room={letters} ink="secondary" codeClass="font-terminal text-code" />}
      <span className="tabular-nums text-[color:var(--color-text-secondary)]">{children}</span>
    </li>
  );
}

/** What it did before what it does now, the newest first. While the person has scrolled, new ones wait for a press. */
export function LastSteps({ row, trail, nowMs, isScrolled, isAsking, above, letters }: { row: ListRow; isAsking: boolean; trail: StepTrailState; nowMs: number; isScrolled: boolean; /** The one that stands over the list already. */ above: AgentStep | null; letters: number }) {
  const t = useTranslations('workStatus');
  const words = useAgeWords();
  const [all, setAll] = useState(false);
  const latest = openedSteps(row.agent, trail).filter(({ step }) => step.startedAtMs !== above?.startedAtMs || step.tool !== above.tool);
  const [kept, take] = useFrozen(latest, isScrolled);
  const steps = heldInPlace<OpenedStep>(kept, latest);
  const newest = kept[0]?.step.startedAtMs ?? -Infinity;
  const waiting = latest.filter(({ step }) => step.startedAtMs > newest).length;
  // While others do the work, what this one did before says little of it.
  const isHandedOut = row.agent.state === 'working' && row.agent.allSubagents.length > 0;
  if (steps.length === 0 || isHandedOut) return null;
  const knownMs = stepsKnownFromMs([row], trail.hands, nowMs - RUN_CLOCK_SPAN_S * 1000);
  const rest = steps.length - SHOWN;
  return (
    <Part title={t(above === null && !isAsking ? 'outside.lately' : 'outside.before')} aside={waiting > 0 ? <button type="button" data-testid="monitor-new-steps" onClick={take} className={cn(PRESS_CLASS, 'text-[color:var(--color-text-primary)]')}>{t('list.newSteps', { count: waiting })}</button> : null}>
      <ul>
        {(all ? steps : steps.slice(0, SHOWN)).map(({ key, step }) => {
          const tookMs = step.endedAtMs === null ? null : step.endedAtMs - step.startedAtMs;
          return (
            <StepRow key={key} step={step} letters={letters}>
              {step.failed ? <span aria-hidden className="text-[color:var(--workshop-act-text)]">{t('row.stepFailed')}</span> : tookMs !== null && tookMs >= TOOK_FROM_MS ? t('outside.took', { age: words(stepAgeOf(0, tookMs, 'active').text) }) : null}
            </StepRow>
          );
        })}
      </ul>
      {!all && rest > 0 ? <button type="button" data-testid="monitor-more-steps" onClick={() => setAll(true)} className={PRESS_CLASS}>{t('resources.rest', { count: rest })}</button>
        : all && knownMs !== null ? <p className="pt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('field.knownFrom', { time: clockTime(knownMs) })}</p> : null}
    </Part>
  );
}

/** What it left running while it goes on. */
export function BackgroundSteps({ steps, letters }: { steps: readonly StepOnLine[]; letters: number }) {
  const t = useTranslations('workStatus.side');
  return steps.length === 0 ? null : <Part title={t('jobs')}><ul>{steps.map((step, index) => <StepRow key={index} step={step} letters={letters} />)}</ul></Part>;
}
