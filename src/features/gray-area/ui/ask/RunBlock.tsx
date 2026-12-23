import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import type { GrayAreaAgent, GrayAreaRun } from '../../model/investigation/run';
import { NOTE, PathText, PRIMARY, SECONDARY, TEXT_ACT } from '../panel-parts';

function useElapsed(startedAt: number): string {
  const t = useTranslations('grayArea');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const { hours, minutes, seconds } = elapsedParts(now - startedAt);
  if (hours > 0) return t('elapsedHours', { hours, minutes });
  return minutes > 0 ? t('elapsedMinutes', { minutes, seconds }) : t('elapsedSeconds', { seconds });
}

function Working({ run, label }: { run: GrayAreaRun; label: string }) {
  const t = useTranslations('grayArea');
  const locale = useLocale();
  const elapsed = useElapsed(run.startedAt);
  return (
    <div className="flex items-center gap-1.5">
      <svg aria-hidden viewBox="0 0 14 14" className="size-3.5 shrink-0 overflow-visible">
        <circle cx={7} cy={7} r={4} fill="var(--color-indigo-a40)" className="motion-run-pulse" />
        <circle cx={7} cy={7} r={3.5} fill="var(--color-indigo-accent)" />
      </svg>
      <p className={cn(PRIMARY, 'min-w-0 flex-1')}>{t('running', { name: locale === 'ko' ? `${label}가` : label })}</p>
      <span className={cn(NOTE, 'shrink-0 tabular-nums')}>{elapsed}</span>
    </div>
  );
}

/** What a question that no longer runs left behind. */
const ENDED = { answered: 'answerInChat', refused: 'continuation.refused', stopped: 'continuation.partial' } as const;

/** The agent at work on this question, or how it ended when no recorded answer can be shown. */
export function RunBlock({ run, agent }: { run: GrayAreaRun; agent: GrayAreaAgent }) {
  const t = useTranslations('grayArea');
  const openChat = <button type="button" className={cn(TEXT_ACT, 'text-body leading-body')} onClick={agent.onOpenChat}>{t('openChat')}</button>;
  if (run.state !== 'running') {
    return (
      <div data-testid="gray-area-run" data-state={run.state} className="space-y-2">
        <p role="status" className={cn(SECONDARY, 'break-keep')}>{t(ENDED[run.state])}</p>
        {openChat}
      </div>
    );
  }
  return (
    <div data-testid="gray-area-run" data-state="running">
      <Working run={run} label={agent.label ?? ''} />
      {run.waiting ? <p role="status" className={cn(SECONDARY, 'mt-2 break-keep')}>{t('runWaits')}</p> : run.step ? (
        <p className={cn(NOTE, 'mt-2 truncate')} title={run.step.target ?? undefined}>
          {run.step.target ? <><PathText path={run.step.target} className="text-[color:var(--map-panel-text-secondary)]" /> </> : null}{run.step.act}
        </p>
      ) : null}
      <div className="mt-3 flex items-center gap-4">
        <Button variant="outline" size="sm" disabled={!run.onStop} onClick={() => run.onStop?.()}>{t('stop')}</Button>
        {openChat}
      </div>
    </div>
  );
}
