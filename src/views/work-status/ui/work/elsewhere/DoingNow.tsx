import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import type { AgentStep } from '@/shared/lib/work-status/tauri-work-status';

import { LiveStepLine } from '@/shared/ui/step-line/step-line';
import { STILL_AFTER_MS } from '../../../model/board/board-lines';
import { doesOf } from '../../../model/board/step-does';
import { DoesMark, NAME_CLASS, Time } from './row-parts';

/** A lead whose last step ended this long ago, with subagents at work, is waiting for them. */
const WAITS_AFTER_MS = 60_000;
/** A command as written, on ground of its own. */
export const COMMAND_CLASS = 'rounded-chip bg-[color:var(--color-overlay-recessed)] px-4 py-2.5';

/** The step written in full as what the lead does now; `null` where another sentence or nothing stands there, so its last step is only in the list. */
export function stepNowOf({ line, recent, allSubagents }: RunningAgent, nowMs: number): AgentStep | null {
  if (line.kind === 'finished' || line.kind === 'ended' || line.kind === 'turn' || line.kind === 'programs' || line.kind === 'waitsForSubagents') return null;
  const step = recent.at(-1);
  if (!step || (allSubagents.length > 0 && step.endedAtMs !== null && nowMs - step.endedAtMs > WAITS_AFTER_MS)) return null;
  return step;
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
  const is = endedAtMs === null ? 'now' : nowMs - endedAtMs >= STILL_AFTER_MS ? 'lastLong' : 'last';
  return (
    <section data-testid="work-doing-now" className="relative -mx-4 grid gap-2.5 rounded-card bg-[color:var(--color-overlay-1)] p-3">
      {endedAtMs === null && noCpuSinceMs === null ? <span aria-hidden className="outside-lane absolute inset-0" /> : null}
      <div className="relative flex items-center gap-3.5 pr-1">
        <DoesMark does={doesOf(step)} />
        <h4 title={step.line.description ?? undefined} className={NAME_CLASS}>{step.line.description ?? t(`outside.${is}`)}</h4>
        {noCpuSinceMs !== null ? <Time sinceMs={noCpuSinceMs} nowMs={nowMs}>{(age) => t('row.noCpu', { age })}</Time>
          : endedAtMs === null ? <Time sinceMs={startedAtMs} nowMs={nowMs}>{(age) => t('outside.running', { age })}</Time>
          : <Time sinceMs={endedAtMs} nowMs={nowMs} className={failed ? 'text-[color:var(--workshop-act-text)]' : undefined}>{(age) => t(failed ? 'row.failed' : 'row.ran', { age })}</Time>}
      </div>
      {/* One line for every command, so what stands under it does not move with its length. */}
      <div className={cn(COMMAND_CLASS, 'relative flex')}><LiveStepLine step={step} room={letters} ink="primary" codeClass="font-terminal text-terminal" className="text-body leading-body-lg" /></div>
    </section>
  );
}
