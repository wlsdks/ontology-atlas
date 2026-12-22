import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import type { MapOfRepository } from '../../model/monitor-view';
import { StepTime } from '../list/StepTime';
import { StepWords } from '../list/StepWords';
import { FilesOnMap } from './FilesOnMap';

const HEAD_CLASS = 'text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]';
const ROW_CLASS = 'grid grid-cols-[var(--work-run-time-col)_minmax(0,1fr)] items-center gap-x-4 text-body leading-body';
const PLAIN_CLASS = 'truncate text-[color:var(--color-text-tertiary)]';
const COMMITS_SHOWN = 8;

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-1">
      <h3 className={HEAD_CLASS}>{title}</h3>
      {children}
    </section>
  );
}

/**
 * An opened agent, under its row: its last eight steps with how long each took and its failed
 * marks, every subagent with its task, step and time, the files it changed under the concepts that
 * cite them, its commits and background jobs, and model and context for reference.
 */
export function AgentDetail({ agent, activity, nowMs, sharedWith, map }: {
  agent: RunningAgent;
  activity: WorktreeActivity | null;
  nowMs: number;
  /** The names of the agents whose folder this one shares. */
  sharedWith: readonly string[];
  map: MapOfRepository;
}) {
  const t = useTranslations('workStatus');
  const files = agent.line.kind === 'finished' || agent.line.kind === 'ended' ? agent.line.files : null;
  const changed = activity ? [...new Set([...activity.files.map(file => file.path), ...activity.committedFiles])] : [];
  const shareFiles = agent.sharesWith.length === 0;
  return (
    <div
      data-testid="running-agent-detail"
      className="grid gap-5 border-t border-[color:var(--color-border-soft)] pb-5 pt-4 pr-5"
      style={{ paddingLeft: 'calc(16px + var(--work-run-figure-w) + var(--work-run-figure-gutter))' }}
    >
      <p className="pl-[calc(var(--work-run-time-col)+16px)] text-body leading-body text-[color:var(--color-text-tertiary)]">
        {[t(`tool.${agent.tool === 'atlas' ? 'acp' : agent.tool}`), agent.pid !== null ? `pid ${agent.pid}` : null, agent.model, agent.contextTokens !== null ? t('side.context', { tokens: agent.contextTokens }) : null]
          .filter(Boolean)
          .join(' · ')}
        {agent.branch ? <> · <code className="font-mono">{agent.branch}</code></> : null}
        {sharedWith.length > 0 ? <> · {t('row.shares', { who: sharedWith.join(', ') })}</> : null}
      </p>
      {agent.recent.length > 0 ? (
        <Part title={t('side.steps')}>
          {agent.recent.toReversed().map((step, index) => (
            <div key={index} className={ROW_CLASS}>
              {step.endedAtMs !== null
                ? <StepTime sinceMs={0} tookMs={step.endedAtMs - step.startedAtMs} activity="active" nowMs={nowMs} tone="still" />
                : <StepTime sinceMs={step.startedAtMs} activity={agent.activity} nowMs={nowMs} tone="live" />}
              <StepWords step={{ step, kind: step.line.kind, running: step.endedAtMs === null }} ink={step.endedAtMs === null ? 'primary' : 'secondary'} testId="running-detail-step" withKind />
            </div>
          ))}
        </Part>
      ) : null}
      {agent.allSubagents.length > 0 ? (
        <Part title={t('head.subagents', { count: agent.allSubagents.length })}>
          {agent.allSubagents.map(subagent => (
            <div key={subagent.number} className={ROW_CLASS}>
              {subagent.sinceMs !== null ? <StepTime sinceMs={subagent.sinceMs} activity={subagent.activity} nowMs={nowMs} tone="still" /> : <span />}
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex-none tabular-nums text-[color:var(--color-text-tertiary)]">{t('row.sub', { number: subagent.number })}</span>
                {subagent.task ? <span className="max-w-[40%] flex-none truncate text-[color:var(--color-text-secondary)]">{subagent.task}</span> : <span className={PLAIN_CLASS}>{subagent.type}</span>}
                <StepWords step={subagent.step} ink="tertiary" withKind />
              </span>
            </div>
          ))}
        </Part>
      ) : null}
      {agent.background.length > 0 ? (
        <Part title={t('side.jobs')}>
          {agent.background.map((step, index) => (
            <div key={index} className={ROW_CLASS}>
              <StepTime sinceMs={step.step.startedAtMs} activity="noSign" nowMs={nowMs} tone="still" />
              <StepWords step={step} ink="secondary" withKind />
            </div>
          ))}
        </Part>
      ) : null}
      {shareFiles && (changed.length > 0 || (files?.names.length ?? 0) > 0) ? (
        <Part title={t('side.files')}>
          <FilesOnMap paths={changed.length > 0 ? changed : (files?.names ?? [])} map={map} />
        </Part>
      ) : null}
      {activity?.commits && activity.commits.length > 0 && !activity.onBase ? (
        <Part title={t('panel.commitsTitle')}>
          {activity.commits.slice(0, COMMITS_SHOWN).map(commit => (
            <div key={commit.hash} className={ROW_CLASS}>
              <code className="truncate text-right font-mono text-[color:var(--color-text-tertiary)]">{commit.hash.slice(0, 7)}</code>
              <span className="truncate text-[color:var(--color-text-secondary)]">{commit.subject}</span>
            </div>
          ))}
        </Part>
      ) : null}
    </div>
  );
}
