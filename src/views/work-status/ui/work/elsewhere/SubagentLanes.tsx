import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { RunningSubagent } from '@/shared/lib/work-status/signals/running-board';

import { DoesMark, NAME_CLASS, Time } from './row-parts';
import { doesOf } from '../../../model/board/step-does';

/** A subagent's step is timed once it runs this long: a shorter one changes before it is read. */
const LONG_STEP_MS = 60_000;
/** Under this the lanes would tell seconds apart as if they were hours. */
const SHORTEST_SPAN_MS = 60_000;

/** The work handed out: each by its task, with what it is at, on a lane from when it began until now. The longest fills its row. */
export function SubagentLanes({ subagents, nowMs }: { subagents: readonly RunningSubagent[]; nowMs: number }) {
  if (subagents.length === 0) return null;
  const spanMs = Math.max(SHORTEST_SPAN_MS, ...subagents.map(({ startedAtMs }) => (startedAtMs === null ? 0 : nowMs - startedAtMs)));
  return <ul className="-mx-4 grid gap-1.5">{subagents.map((each) => <Lane key={each.number} subagent={each} spanMs={spanMs} nowMs={nowMs} />)}</ul>;
}

function Lane({ subagent: { state, task, type, step, sinceMs, startedAtMs }, spanMs, nowMs }: { subagent: RunningSubagent; spanMs: number; nowMs: number }) {
  const t = useTranslations('workStatus');
  const does = step ? doesOf(step.step) : null;
  const long = state !== 'quiet' && step?.running && nowMs - step.step.startedAtMs >= LONG_STEP_MS ? step.step : null;
  const said = state === 'waiting' ? <span className="text-[color:var(--color-status-warning)]">{t('group.needsYou')}</span>
    : state === 'quiet' && sinceMs !== null ? <Time sinceMs={sinceMs} nowMs={nowMs}>{(age) => t('row.subagent.quiet', { age })}</Time>
    : does === null ? (task === null ? null : type)
    : <>{t(`outside.does.${does}`)}{long ? <Time sinceMs={long.startedAtMs} nowMs={nowMs} className="ml-2 text-[color:var(--color-text-primary)]">{(age) => t('outside.running', { age })}</Time> : null}</>;
  return (
    <li data-testid="monitor-subagent" data-state={state} className="relative flex h-13 items-center gap-3.5 rounded-card bg-[color:var(--color-overlay-1)] pl-3 pr-4">
      {startedAtMs !== null && state === 'working' ? <span aria-hidden data-testid="monitor-subagent-lane" className="outside-lane absolute inset-y-0 right-0" style={{ width: `${Math.round(((nowMs - startedAtMs) / spanMs) * 1000) / 10}%` }} /> : null}
      <DoesMark does={does} />
      <span className="relative min-w-0 flex-1">
        <span title={task ?? type} className={cn(NAME_CLASS, 'block')}>{task ?? type}</span>
        {said ? <span title={step?.step.line.full ?? undefined} className="block truncate text-body leading-body text-[color:var(--color-text-secondary)]">{said}</span> : null}
      </span>
      {startedAtMs !== null ? <Time sinceMs={startedAtMs} nowMs={nowMs} className="relative text-[color:var(--color-text-primary)]">{(age) => age}</Time> : null}
    </li>
  );
}
