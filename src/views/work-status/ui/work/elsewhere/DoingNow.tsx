import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { RunningAgent, RunningSubagent } from '@/shared/lib/work-status/signals/running-board';
import type { AgentStep } from '@/shared/lib/work-status/tauri-work-status';

import { LiveStepLine } from '../../sessions/StepLine';
import { useAge } from '../../sessions/use-age';

/** A lead whose last step ended this long ago, with subagents at work, is waiting for them. */
const WAITS_AFTER_MS = 60_000;
/** A subagent's step is named once it runs this long: a shorter one changes before it is read. */
const LONG_STEP_MS = 60_000;
const NAME_CLASS = 'min-w-0 flex-1 truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const TIME_CLASS = 'flex-none text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]';
/** A command as written, on ground of its own. */
export const COMMAND_CLASS = 'rounded-card bg-[color:var(--color-overlay-recessed)] px-4 py-2.5';

/** The step written in full as what the lead does now; `null` where another sentence or nothing stands there, so its last step is only in the list. */
export function stepNowOf({ line, recent, allSubagents }: RunningAgent, nowMs: number): AgentStep | null {
  if (line.kind === 'finished' || line.kind === 'ended' || line.kind === 'turn' || line.kind === 'programs' || line.kind === 'waitsForSubagents') return null;
  const step = recent.at(-1);
  if (!step || (allSubagents.length > 0 && step.endedAtMs !== null && nowMs - step.endedAtMs > WAITS_AFTER_MS)) return null;
  return step;
}

function Time({ sinceMs, nowMs, className, children }: { sinceMs: number; nowMs: number; className?: string; children: (age: string) => ReactNode }) {
  return <span className={cn(TIME_CLASS, className)}>{children(useAge(sinceMs, nowMs).words)}</span>;
}

/** What the lead does now: in the agent's own words where it gave any, with the command under them. */
export function DoingNow({ agent, nowMs, letters }: { agent: RunningAgent; nowMs: number; letters: number }) {
  const t = useTranslations('workStatus');
  const { line } = agent;
  if (line.kind === 'programs') return line.programs.length === 0 ? null : <p className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t('row.programs', { programs: line.programs.map((program) => t(`load.tool.${program}`)).join(', ') })}</p>;
  const step = stepNowOf(agent, nowMs);
  if (!step) return null;
  const { endedAtMs, startedAtMs, failed } = step;
  const noCpuSinceMs = line.kind === 'step' ? line.noCpuSinceMs : null;
  return (
    <section data-testid="work-doing-now" className="grid gap-2">
      <div className="flex items-baseline gap-4">
        <h4 title={step.line.description ?? undefined} className={NAME_CLASS}>{step.line.description ?? t(endedAtMs === null ? 'outside.now' : 'outside.last')}</h4>
        {noCpuSinceMs !== null ? <Time sinceMs={noCpuSinceMs} nowMs={nowMs}>{(age) => t('row.noCpu', { age })}</Time>
          : endedAtMs === null ? <Time sinceMs={startedAtMs} nowMs={nowMs}>{(age) => t('outside.running', { age })}</Time>
          : <Time sinceMs={endedAtMs} nowMs={nowMs} className={failed ? 'text-[color:var(--workshop-act-text)]' : undefined}>{(age) => t(failed ? 'row.failed' : 'row.ran', { age })}</Time>}
      </div>
      {/* One line for every command, so what stands under it does not move with its length. */}
      <div className={cn(COMMAND_CLASS, 'flex')}><LiveStepLine step={step} room={letters} ink="primary" codeClass="font-terminal text-terminal" className="text-body leading-body-lg" /></div>
    </section>
  );
}

/** The work handed out, each by its task and for how long; a step only where it takes long, as that says why. */
export function Subagents({ subagents, nowMs }: { subagents: readonly RunningSubagent[]; nowMs: number }) {
  if (subagents.length === 0) return null;
  return <ul className="grid gap-3.5">{subagents.map((each) => <Subagent key={each.number} subagent={each} nowMs={nowMs} />)}</ul>;
}

function Subagent({ subagent: { state, task, type, step, sinceMs, startedAtMs }, nowMs }: { subagent: RunningSubagent; nowMs: number }) {
  const t = useTranslations('workStatus');
  const long = state !== 'quiet' && step?.running && nowMs - step.step.startedAtMs >= LONG_STEP_MS ? step.step : null;
  return (
    <li data-testid="monitor-subagent" data-state={state}>
      <div className="flex items-baseline gap-4">
        <span title={task ?? type} className={NAME_CLASS}>{task ?? type}</span>
        {state === 'waiting' ? <span className={cn(TIME_CLASS, 'text-[color:var(--color-status-warning)]')}>{t('group.needsYou')}</span>
          : state === 'quiet' && sinceMs !== null ? <Time sinceMs={sinceMs} nowMs={nowMs} className="text-[color:var(--color-text-primary)]">{(age) => t('row.subagent.quiet', { age })}</Time>
          : startedAtMs !== null ? <Time sinceMs={startedAtMs} nowMs={nowMs}>{(age) => t('age.for', { age })}</Time> : null}
      </div>
      {long ? (
        <p className="flex items-baseline gap-3 text-body leading-body text-[color:var(--color-text-secondary)]">
          <span title={long.line.full ?? undefined} className="min-w-0 truncate">{long.line.description ?? <code className="font-terminal text-code [font-variant-ligatures:none]">{long.line.words.join(' ')}</code>}</span>
          <Time sinceMs={long.startedAtMs} nowMs={nowMs} className="text-[color:var(--color-text-primary)]">{(age) => t('outside.running', { age })}</Time>
        </p>
      ) : null}
    </li>
  );
}
