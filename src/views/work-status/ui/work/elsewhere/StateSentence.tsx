import { Pause, Power, X, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { newestStepOf, type RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import type { TerminalProgram } from '@/shared/lib/work-status/tauri-work-status';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { isOnlyRunning } from '../../sessions/list-layout';
import { useAge } from '../../sessions/use-age';

/** The name of the terminal an agent runs in, or `none`, as the sentences here choose by. */
export function useTerminalName(): (terminal: TerminalProgram | null) => string {
  const t = useTranslations('workStatus.terminal');
  return (terminal) => (terminal === null ? 'none' : t(terminal));
}

type StopIs = 'stopped' | 'maybeStopped' | 'failed' | 'ended';
const STOPS: Record<StopIs, LucideIcon> = { stopped: Pause, maybeStopped: Pause, failed: X, ended: Power };

/** That it no longer works, before the sentence that says since when. */
function StopMark({ is }: { is: StopIs }) {
  const t = useTranslations('workStatus.outside.stop');
  const Mark = STOPS[is];
  return (
    <p data-testid="work-elsewhere-stop" data-stop={is} className={cn('mb-3 flex h-7 w-fit items-center gap-1.5 rounded-chip bg-[color:var(--color-overlay-3)] pl-2 pr-2.5 text-body leading-body font-[var(--font-weight-emphasis)]', is === 'failed' ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-primary)]')}>
      <Mark aria-hidden size={ICON_SIZE.sm} className={Mark === Pause ? 'fill-current' : undefined} />
      {t(is)}
    </p>
  );
}

/** The answer a press on a session asks for: what it does, and whether it needs the person. */
export function Said({ children, more, mark, aside }: { children: ReactNode; more?: ReactNode; mark?: StopIs; aside?: ReactNode }) {
  return (
    <header className="flex items-start gap-4">
      <div className="min-w-0 flex-1">
        {mark ? <StopMark is={mark} /> : null}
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
export function StateSentence({ agent, nowMs, showsAnswer, aside }: { agent: RunningAgent; nowMs: number; /** Its last answer stands below, with what it may ask. */ showsAnswer: boolean; aside: ReactNode }) {
  const t = useTranslations('workStatus.outside');
  const terminal = useTerminalName()(agent.terminal);
  const { state, line, lastSignAtMs, allSubagents } = agent;
  const since = (sinceMs: number | null, aged: (age: string) => string, unknown: string) => (sinceMs === null ? unknown : <Aged sinceMs={sinceMs} nowMs={nowMs}>{aged}</Aged>);
  if (line.kind === 'ended') return <Said mark="ended" aside={aside}>{since(line.endedAtMs, (age) => t('ended', { age }), '')}</Said>;
  switch (state) {
    case 'failed':
      return <Said mark="failed" aside={aside} more={t('look', { terminal })}>{since(newestStepOf(agent)?.step.endedAtMs ?? lastSignAtMs, (age) => t('failed', { age }), t('failedOnce'))}</Said>;
    case 'quiet':
      return <Said mark="maybeStopped" aside={aside} more={t('look', { terminal })}>{since(lastSignAtMs, (age) => t('quiet', { age }), t('quietNow'))}</Said>;
    case 'finished':
    case 'idle':
      return <Said mark="stopped" aside={aside} more={agent.tool === 'atlas' ? undefined : t(showsAnswer ? 'answerThere' : 'lookForQuestion', { terminal })}>{since(line.kind === 'finished' ? line.endedAtMs : null, (age) => t('answered', { age }), t('answeredOnce'))}</Said>;
    default:
      if (isOnlyRunning(agent)) return <Said aside={aside} more={t('unread')}>{t('runs')}</Said>;
      return <Said aside={aside} more={t('nothingToAnswer')}>{allSubagents.length > 0 ? t('subagents', { count: allSubagents.length }) : t('works')}</Said>;
  }
}
