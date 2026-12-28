import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { newestStepOf } from '@/shared/lib/work-status/signals/running-board';

import type { SessionHue } from '../../model/monitor-view';
import { isOnlyRunning, type ListRow } from './list-layout';
import { sessionColour } from '../bar/session-colour';
import { useAge, type Age } from './use-age';

const CHIP_CLASS = 'inline-flex h-5.5 flex-none items-center gap-1.5 whitespace-nowrap rounded-chip px-2 text-label font-[var(--font-weight-emphasis)] tabular-nums';
const WORD_CLASS = 'flex-none whitespace-nowrap text-body leading-body tabular-nums';
const FAILED_INK = 'text-[color:var(--workshop-act-text)]';

/** The mark of a step that runs now, in its session's colour. */
export const RunningBar = ({ hue, small = false }: { hue: SessionHue; small?: boolean }) => (
  <span aria-hidden className={cn('h-1 flex-none rounded-full', small ? 'w-2' : 'w-2.5')} style={{ background: sessionColour(hue) }} />
);

/** How long a step has run, in its session's colour. */
export function RunningChip({ hue, sinceMs, nowMs }: { hue: SessionHue; sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.row');
  const age = useAge(sinceMs, nowMs);
  return (
    <span className={cn(CHIP_CLASS, 'text-[color:var(--color-text-primary)]')} style={{ background: `color-mix(in srgb, ${sessionColour(hue)} 20%, transparent)` }}>
      <RunningBar hue={hue} />
      {age.underOneSecond ? t('justStarted') : t('running', { age: age.words })}
    </span>
  );
}

function Since({ sinceMs, nowMs, children }: { sinceMs: number; nowMs: number; children: (age: Age) => ReactNode }) {
  return children(useAge(sinceMs, nowMs));
}

/** The word at a row's right: its state, with the one time that belongs to it. */
export function StateWord({ row, nowMs }: { row: ListRow; nowMs: number }) {
  const t = useTranslations('workStatus');
  const { agent, hue } = row;
  const newest = newestStepOf(agent)?.step ?? null;
  const failed = ({ words }: Age) => t('row.failed', { age: words });
  const running = (sinceMs: number) => <RunningChip hue={hue} sinceMs={sinceMs} nowMs={nowMs} />;

  // Also of one the board tells of no more.
  if (agent.line.kind === 'ended') {
    return (
      <Since sinceMs={agent.line.endedAtMs} nowMs={nowMs}>
        {age => <span className={cn(CHIP_CLASS, 'bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]')}>{t('row.subagent.ended', { age: age.words })}</span>}
      </Since>
    );
  }
  switch (agent.state) {
    case 'failed': {
      const sinceMs = newest?.endedAtMs ?? agent.lastSignAtMs;
      const chip = (words: string) => <span className={cn(CHIP_CLASS, FAILED_INK, 'bg-[color:var(--color-danger-a12)]')}>{words}</span>;
      return sinceMs === null ? chip(t('state.failed')) : <Since sinceMs={sinceMs} nowMs={nowMs}>{age => chip(failed(age))}</Since>;
    }
    case 'quiet':
      return agent.lastSignAtMs === null ? null : (
        <Since sinceMs={agent.lastSignAtMs} nowMs={nowMs}>
          {age => <span className={cn(CHIP_CLASS, 'bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]')}>{t('row.subagent.quiet', { age: age.words })}</span>}
        </Since>
      );
    case 'finished': {
      const endedAtMs = agent.line.kind === 'finished' ? agent.line.endedAtMs : null;
      const word = (words: string) => <span className={cn(WORD_CLASS, 'text-[color:var(--color-text-secondary)]')}>{words}</span>;
      return endedAtMs === null ? word(t('group.finished')) : <Since sinceMs={endedAtMs} nowMs={nowMs}>{age => word(t('row.finished', { age: age.words }))}</Since>;
    }
    case 'idle': {
      const endedAtMs = agent.line.kind === 'finished' ? agent.line.endedAtMs : null;
      const word = (age: string) => <span className={cn(WORD_CLASS, 'text-[color:var(--color-text-tertiary)]')}>{t('group.idle')}{age ? ` ${age}` : null}</span>;
      return endedAtMs === null ? word('') : <Since sinceMs={endedAtMs} nowMs={nowMs}>{age => word(age.words)}</Since>;
    }
    case 'working':
      if (newest === null) {
        if (agent.line.kind === 'waitsForSubagents' || agent.line.kind === 'turn') return running(agent.line.sinceMs);
        return <span className={cn(WORD_CLASS, 'text-[color:var(--color-text-secondary)]')}>{t(isOnlyRunning(agent) ? 'startWork.runs' : 'group.working')}</span>;
      }
      if (newest.endedAtMs === null) return running(newest.startedAtMs);
      return (
        <Since sinceMs={newest.endedAtMs} nowMs={nowMs}>
          {age => <span className={cn(WORD_CLASS, newest.failed ? FAILED_INK : 'text-[color:var(--color-text-tertiary)]')}>{newest.failed ? failed(age) : t('row.ran', { age: age.words })}</span>}
        </Since>
      );
    default:
      return agent.ask === null ? null : <WaitWord sinceMs={agent.ask.sinceMs} nowMs={nowMs} />;
  }
}

/** "Needs you 4 min", in the ink that means nothing else on this page. */
export function WaitWord({ sinceMs, nowMs }: { sinceMs: number | null; nowMs: number }) {
  const t = useTranslations('workStatus');
  const className = 'flex-none whitespace-nowrap text-body leading-body tabular-nums text-[color:var(--color-status-warning)] font-[var(--font-weight-emphasis)]';
  if (sinceMs === null) return <span className={className}>{t('group.needsYou')}</span>;
  return <Since sinceMs={sinceMs} nowMs={nowMs}>{age => <span className={className}>{t('group.needsYou')} {t('age.for', { age: age.words })}</span>}</Since>;
}
