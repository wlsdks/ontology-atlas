import { memo, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { RunningAgent, RunningStep, RunningSubagent } from '@/shared/lib/work-status/signals/running-board';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { BranchName } from '@/widgets/workshop-tower';

import { AskBlock, type AskActions } from '../ask/AskBlock';
import { RowLanes } from '../clock/RowLanes';
import type { RunFigure } from '../clock/run-figure';
import { leadLineDropped, rowGeometryOf, waitStartOf } from '../clock/row-geometry';
import { RunLine } from './RunLine';
import { StepTime, useAgeWords } from './StepTime';
import { StepWords } from './StepWords';

export interface RowActions extends AskActions {
  onToggleOpen: (key: string) => void;
  onToggleFold: (key: string) => void;
  onSeen: (seenKey: string) => void;
}

const NAME_CLASS = 'truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const SECONDARY_NAME_CLASS = 'truncate text-[color:var(--color-text-secondary)]';
const WORD_CLASS = 'truncate text-[color:var(--color-text-tertiary)]';
const WAIT_WORD_CLASS = 'truncate text-[color:var(--color-status-warning)]';
const FAILED_WORD_CLASS = 'truncate text-[color:var(--workshop-act-text)]';
const FILES_SHOWN = 2;
const NAME_TOP = 16;
/** A waiting row's time sits on its question's line. */
const WAIT_TIME_TOP = 18;

/** The word beside an agent's name: its state, said once, and where it stands. */
function StateWord({ agent, nowMs }: { agent: RunningAgent; nowMs: number }) {
  const t = useTranslations('workStatus');
  const words = useAgeWords();
  const sub = (subagent: RunningSubagent) => t('row.sub', { number: subagent.number });
  switch (agent.state) {
    case 'asks':
    case 'waitingApproval':
    case 'waitingAnswer':
      return <span className={WAIT_WORD_CLASS}>{agent.liftedBy ? t('row.subagentWaits', { name: sub(agent.liftedBy) }) : t(`state.${agent.state}`)}</span>;
    case 'failed':
      return <span className={FAILED_WORD_CLASS}>{t('state.failed')}</span>;
    case 'quiet':
      return <span className={WORD_CLASS}>{t('row.still')}</span>;
    case 'endedWithWork': {
      const line = agent.line.kind === 'ended' ? agent.line : null;
      const age = line ? words(stepAgeOf(line.endedAtMs, nowMs, 'quiet').text) : '';
      return <span className={WORD_CLASS}>{t('row.endedWithWork', { age, files: line?.files?.total ?? 0 })}</span>;
    }
    case 'finished':
      return <span className={WORD_CLASS}>{t('group.finished')}</span>;
    case 'idle':
      return <span className={WORD_CLASS}>{t('group.idle')}</span>;
    case 'working':
      if (agent.line.kind === 'waitsForSubagents') return <span className={WORD_CLASS}>{t('row.waitsForSubagents', { count: agent.line.count })}</span>;
      return agent.allSubagents.length > 0 ? <span className={WORD_CLASS}>{t('head.subagents', { count: agent.allSubagents.length })}</span> : null;
  }
}

/** The files a finished agent changed: two names, then how many more. */
function FileNames({ names, total }: { names: readonly string[]; total: number }) {
  const t = useTranslations('workStatus.row');
  const shown = names.slice(0, FILES_SHOWN).map(name => name.split('/').at(-1) ?? name);
  const more = total - shown.length;
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <code className="truncate font-mono text-[color:var(--color-text-secondary)]">{shown.join(', ')}</code>
      {more > 0 ? <span className="whitespace-nowrap font-mono text-[color:var(--color-text-secondary)]">{t('moreFiles', { count: more })}</span> : null}
    </span>
  );
}

/** The lead's line under its name: the step now, or what stands in its place. */
function LeadLine({ agent, nowMs, top }: { agent: RunningAgent; nowMs: number; top: number }) {
  const t = useTranslations('workStatus');
  const words = useAgeWords();
  const { line, activity } = agent;
  const minutes = (sinceMs: number) => words(stepAgeOf(sinceMs, nowMs, 'noSign').text);
  switch (line.kind) {
    case 'step': {
      const running = line.step.running;
      const time = line.tookMs !== null
        ? <StepTime sinceMs={0} tookMs={line.tookMs} activity="active" nowMs={nowMs} tone="still" />
        : <StepTime sinceMs={line.sinceMs} activity={activity} nowMs={nowMs} tone={activity === 'active' ? 'live' : 'still'} />;
      return (
        <RunLine top={top} time={time}>
          <StepWords step={line.step} ink={running ? 'primary' : 'tertiary'} />
          {line.noCpuSinceMs !== null ? <span className={WORD_CLASS}>{t('row.noCpu', { age: minutes(line.noCpuSinceMs) })}</span> : null}
        </RunLine>
      );
    }
    case 'waitsForSubagents':
      return <RunLine top={top}><span className={WORD_CLASS}>{t('row.waitsForSubagents', { count: line.count })}</span></RunLine>;
    case 'noStep':
      return <RunLine top={top}>{line.sinceMs !== null ? <span className={WORD_CLASS}>{t('row.noStep', { age: minutes(line.sinceMs) })}</span> : null}</RunLine>;
    case 'programs':
      return (
        <RunLine top={top}>
          {line.programs.length > 0 ? <span className={WORD_CLASS}>{t('row.programs', { programs: line.programs.map(program => t(`load.tool.${program}`)).join(', ') })}</span> : null}
        </RunLine>
      );
    case 'quiet':
      return (
        <RunLine top={top} time={line.sinceMs !== null ? <StepTime sinceMs={line.sinceMs} activity="quiet" nowMs={nowMs} tone="still" /> : null}>
          <StepWords step={line.last} ink="tertiary" />
        </RunLine>
      );
    case 'finished':
    case 'ended':
      return <RunLine top={top}>{line.files && line.files.names.length > 0 ? <FileNames names={line.files.names} total={line.files.total} /> : null}</RunLine>;
  }
}

/** One subagent's own line: its step and time, and its state when it waits, failed or is quiet. */
function SubagentLine({ subagent, first, nowMs, top }: { subagent: RunningSubagent; first: boolean; nowMs: number; top: number }) {
  const t = useTranslations('workStatus');
  const running = subagent.step?.running ?? false;
  const time = subagent.sinceMs !== null && (running || subagent.state !== 'working')
    ? <StepTime sinceMs={subagent.sinceMs} activity={subagent.activity} nowMs={nowMs} tone={subagent.state === 'waiting' ? 'wait' : running && subagent.activity === 'active' ? 'live' : 'still'} />
    : null;
  return (
    <RunLine top={top} testId="running-subagent" lane={first ? t('row.sub', { number: subagent.number }) : subagent.number} time={time}>
      <StepWords step={subagent.step} ink={running ? 'secondary' : 'tertiary'} />
      {subagent.state === 'waiting' ? <span className={WAIT_WORD_CLASS}>{t('state.waitingApproval')}</span> : null}
      {subagent.state === 'quiet' ? <span className={WORD_CLASS}>{t('row.still')}</span> : null}
    </RunLine>
  );
}

/** The one line that stands for subagents past five: the longest running step of them, or the close of an open fold. */
function FoldLine({ agent, nowMs, top, onToggle }: { agent: RunningAgent; nowMs: number; top: number; onToggle: () => void }) {
  const t = useTranslations('workStatus.row');
  const fold = agent.fold;
  if (!fold) return null;
  const longest = fold.longest;
  const time = !fold.open && longest?.step?.running ? <StepTime sinceMs={longest.step.step.startedAtMs} activity={longest.activity} nowMs={nowMs} tone="live" /> : null;
  return (
    <RunLine top={top} time={time}>
      <button
        type="button"
        data-testid="running-fold"
        aria-expanded={fold.open}
        onClick={onToggle}
        className={controlClass({ shape: 'link', tone: 'default', hoverInk: 'strong', className: '-ml-4 flex-none text-body' })}
      >
        <ChevronRight size={ICON_SIZE.sm} aria-hidden className={cn('motion-safe:transition-transform motion-safe:duration-[var(--motion-base)]', fold.open && 'rotate-90')} />
        {fold.open ? t('foldClose', { count: fold.count }) : t('subagents', { count: fold.count })}
      </button>
      {!fold.open && longest ? <StepWords step={longest.step} ink="secondary" testId="running-fold-step" /> : null}
    </RunLine>
  );
}

function BackgroundLine({ step, nowMs, top }: { step: RunningStep; nowMs: number; top: number }) {
  return (
    <RunLine top={top} time={<StepTime sinceMs={step.step.startedAtMs} activity="noSign" nowMs={nowMs} tone="still" />}>
      <StepWords step={step} ink="secondary" testId="running-background" />
    </RunLine>
  );
}

/**
 * One agent's row: its lanes on the clock, its name with the word for its state, then the step now
 * as written with one time, a line per subagent up to five or one fold, and its background jobs. A
 * waiting row asks its question in place. The row is as tall as the lines it names.
 */
export const AgentRow = memo(function AgentRow({ agent, nowMs, figure, open, actions, divider }: {
  agent: RunningAgent;
  nowMs: number;
  figure: RunFigure;
  open: boolean;
  actions: RowActions;
  divider: boolean;
}) {
  const t = useTranslations('workStatus');
  const geometry = rowGeometryOf(agent);
  const extra = geometry.extraTops;
  const lines: ReactNode[] = [];
  agent.subagents.forEach((subagent, index) => {
    const top = extra[index];
    if (top !== undefined) lines.push(<SubagentLine key={`sub-${subagent.number}`} subagent={subagent} first={index === 0} nowMs={nowMs} top={top} />);
  });
  const foldTop = extra[agent.subagents.length];
  if (agent.fold && foldTop !== undefined) lines.push(<FoldLine key="fold" agent={agent} nowMs={nowMs} top={foldTop} onToggle={() => actions.onToggleFold(agent.key)} />);
  const backgroundFrom = agent.subagents.length + (agent.fold ? 1 : 0);
  agent.background.forEach((step, index) => {
    const top = extra[backgroundFrom + index];
    if (top !== undefined) lines.push(<BackgroundLine key={`bg-${step.step.startedAtMs}`} step={step} nowMs={nowMs} top={top} />);
  });
  const label = agent.name ?? agent.branch ?? agent.folder ?? agent.key;
  const waitTime = waitStartOf(agent);
  const nameButton = (className: string, nameClass: string) => (
    <button type="button" aria-expanded={open} onClick={() => actions.onToggleOpen(agent.key)} className={controlClass({ shape: 'link', tone: 'strong', className })}>
      {agent.name ? <span className={nameClass}>{agent.name}</span> : <BranchName branch={label} className={nameClass} />}
    </button>
  );
  return (
    <article
      data-testid="running-row"
      data-agent-key={agent.key}
      data-lines={agent.lines}
      data-state={agent.state}
      aria-label={label}
      className={cn('relative snap-start', divider && 'border-t border-[color:var(--color-border-soft)]')}
      style={{ height: geometry.height }}
    >
      <RowLanes agent={agent} geometry={geometry} nowMs={nowMs} figure={figure} />
      {agent.ask ? (
        <>
          <div className="absolute" style={{ top: 0, bottom: 0, left: 'calc(16px + var(--work-run-figure-w) + var(--work-run-figure-gutter))', width: 'var(--work-run-time-col)' }}>
            {waitTime !== null ? (
              <span className="absolute inset-x-0" style={{ top: WAIT_TIME_TOP }}>
                <StepTime sinceMs={waitTime} activity="noSign" nowMs={nowMs} tone="wait" />
              </span>
            ) : null}
          </div>
          <div className="absolute right-5 bottom-0 top-0" style={{ left: 'calc(16px + var(--work-run-figure-w) + var(--work-run-figure-gutter) + var(--work-run-time-col) + 16px)' }}>
            <AskBlock agent={agent} actions={actions} name={nameButton('min-w-0 max-w-[40%] flex-none text-body', SECONDARY_NAME_CLASS)} />
          </div>
        </>
      ) : (
        <>
          <RunLine top={NAME_TOP}>
            {nameButton('min-w-0 max-w-[60%] flex-none text-body', NAME_CLASS)}
            <StateWord agent={agent} nowMs={nowMs} />
            {agent.state === 'finished' && agent.seenKey ? (
              <button type="button" data-testid="running-seen" onClick={() => actions.onSeen(agent.seenKey!)} className={controlClass({ shape: 'chip', size: 'sm', tone: 'secondary', hoverSurface: 'lift', hoverInk: 'strong', className: 'ml-2 flex-none' })}>
                {t('row.seen')}
              </button>
            ) : null}
          </RunLine>
          {leadLineDropped(agent) ? null : <LeadLine agent={agent} nowMs={nowMs} top={geometry.stepTop} />}
        </>
      )}
      {lines}
    </article>
  );
});
