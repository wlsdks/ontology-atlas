import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { newestStepOf, type RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import type { TerminalProgram } from '@/shared/lib/work-status/tauri-work-status';

import { isOnlyRunning } from '../../sessions/list-layout';
import { useAge } from '../../sessions/use-age';

/** The name of the terminal an agent runs in, or `none`, as the sentences here choose by. */
export function useTerminalName(): (terminal: TerminalProgram | null) => string {
  const t = useTranslations('workStatus.terminal');
  return (terminal) => (terminal === null ? 'none' : t(terminal));
}

/** The answer a press on a session asks for: what it does, and whether it needs the person. */
export function Said({ children, more, aside }: { children: ReactNode; more?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="flex items-start gap-4">
      <div className="min-w-0 flex-1">
        <h3 data-testid="work-elsewhere-says" className="text-question leading-question tracking-question font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">{children}</h3>
        {more ? <p className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{more}</p> : null}
      </div>
      {aside}
    </header>
  );
}

function Aged({ sinceMs, nowMs, children }: { sinceMs: number; nowMs: number; children: (age: string) => ReactNode }) {
  return children(useAge(sinceMs, nowMs).words);
}

/** What a session that asks nothing does. One at rest is never called done: an agent that asks in plain words rests too. */
export function StateSentence({ agent, nowMs, aside }: { agent: RunningAgent; nowMs: number; aside: ReactNode }) {
  const t = useTranslations('workStatus.outside');
  const terminal = useTerminalName()(agent.terminal);
  const { state, line, lastSignAtMs, allSubagents } = agent;
  const since = (sinceMs: number | null, aged: (age: string) => string, unknown: string) => (sinceMs === null ? unknown : <Aged sinceMs={sinceMs} nowMs={nowMs}>{aged}</Aged>);
  if (line.kind === 'ended') return <Said aside={aside}>{since(line.endedAtMs, (age) => t('ended', { age }), '')}</Said>;
  switch (state) {
    case 'failed':
      return <Said aside={aside} more={t('look', { terminal })}>{since(newestStepOf(agent)?.step.endedAtMs ?? lastSignAtMs, (age) => t('failed', { age }), t('failedOnce'))}</Said>;
    case 'quiet':
      return <Said aside={aside} more={t('look', { terminal })}>{since(lastSignAtMs, (age) => t('quiet', { age }), t('quietNow'))}</Said>;
    case 'finished':
    case 'idle':
      return <Said aside={aside} more={agent.tool === 'atlas' ? undefined : t('lookForQuestion', { terminal })}>{since(line.kind === 'finished' ? line.endedAtMs : null, (age) => t('answered', { age }), t('answeredOnce'))}</Said>;
    default:
      if (isOnlyRunning(agent)) return <Said aside={aside} more={t('unread')}>{t('runs')}</Said>;
      return <Said aside={aside} more={t('nothingToAnswer')}>{allSubagents.length > 0 ? t('subagents', { count: allSubagents.length }) : t('works')}</Said>;
  }
}
