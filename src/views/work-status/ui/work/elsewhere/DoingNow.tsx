import { useTranslations } from 'use-intl';

import type { RunningAgent, RunningSubagent } from '@/shared/lib/work-status/signals/running-board';
import type { AgentStep } from '@/shared/lib/work-status/tauri-work-status';

import { LiveStepLine } from '@/shared/ui/step-line/step-line';
import { useAge } from '../../sessions/use-age';

/** A lead whose last step ended this long ago, with subagents at work, is waiting for them. */
const WAITS_AFTER_MS = 60_000;
/** Two lines for every command, so what stands under it does not move with its length. */
const NOW_CLASS = 'mt-1.5 min-h-11 font-terminal text-terminal leading-body-lg';
const SAID_CLASS = 'mt-1.5 min-h-11 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]';

/** The step written in full as what the lead does now; `null` where another sentence or nothing stands there, so its last step is only in the list. */
export function stepNowOf({ line, recent, allSubagents }: RunningAgent, nowMs: number): AgentStep | null {
  if (line.kind === 'finished' || line.kind === 'ended' || line.kind === 'turn' || line.kind === 'programs' || line.kind === 'waitsForSubagents') return null;
  const step = recent.at(-1);
  if (!step || (allSubagents.length > 0 && step.endedAtMs !== null && nowMs - step.endedAtMs > WAITS_AFTER_MS)) return null;
  return step;
}

/** What the lead does now, or did last, as it was typed; nothing for one that finished or whose steps are not read. */
export function DoingNow({ agent, nowMs }: { agent: RunningAgent; nowMs: number }) {
  const t = useTranslations('workStatus');
  const { line, allSubagents } = agent;
  if (line.kind === 'finished' || line.kind === 'ended' || line.kind === 'turn') return null;
  if (line.kind === 'programs') return line.programs.length === 0 ? null : <p className={SAID_CLASS}>{t('row.programs', { programs: line.programs.map((program) => t(`load.tool.${program}`)).join(', ') })}</p>;
  const step = stepNowOf(agent, nowMs);
  if (!step) return line.kind === 'waitsForSubagents' || allSubagents.length > 0 ? <p className={SAID_CLASS}>{t('row.waitsForSubagents', { count: allSubagents.length })}</p> : null;
  return (
    <div data-testid="work-doing-now" className={NOW_CLASS}>
      <LiveStepLine step={step} room={Infinity} ink="primary" codeClass="font-terminal" className="line-clamp-2 whitespace-normal [overflow-wrap:anywhere]" />
      {line.kind === 'step' && line.noCpuSinceMs !== null ? <NoCpu sinceMs={line.noCpuSinceMs} nowMs={nowMs} /> : null}
    </div>
  );
}

function NoCpu({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.row');
  return <span className="block font-sans text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{t('noCpu', { age: useAge(sinceMs, nowMs).words })}</span>;
}

export function Subagents({ subagents, nowMs, letters }: { subagents: readonly RunningSubagent[]; nowMs: number; letters: number }) {
  const t = useTranslations('workStatus');
  if (subagents.length === 0) return null;
  return (
    <ul className="pt-3">
      {subagents.map(({ number, state, task, type, step, sinceMs }) => (
        <li key={number} data-testid="monitor-subagent" data-state={state} title={task ?? undefined} className="grid h-7 grid-cols-[9rem_minmax(0,1fr)_auto] items-center gap-x-4 text-body leading-body">
          <span className="truncate text-[color:var(--color-text-tertiary)]">{type}</span>
          {step ? <LiveStepLine step={step.step} room={letters} ink="secondary" codeClass="font-terminal text-code" /> : <span className="truncate text-[color:var(--color-text-secondary)]">{task}</span>}
          {state === 'waiting' ? <span className="text-[color:var(--color-status-warning)]">{t('group.needsYou')}</span> : state === 'quiet' && sinceMs !== null ? <Quiet sinceMs={sinceMs} nowMs={nowMs} /> : null}
        </li>
      ))}
    </ul>
  );
}

function Quiet({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.row.subagent');
  return <span className="text-label leading-label tabular-nums text-[color:var(--color-text-primary)]">{t('quiet', { age: useAge(sinceMs, nowMs).words })}</span>;
}
