import { useEffect, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { Button, LiveAnnouncer } from '@/shared/ui';
import { useBusyLabel } from '@/shared/ui/controls/use-busy-label';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { JobWork, WorkRun } from '../model/job-work';
import type { TeachAgent } from '../model/use-teach-folder';
import { StopButton } from './teach-parts';

const secondsOf = (run: WorkRun) => Math.max(1, Math.floor((Date.now() - run.startedAt) / 1000));

/** The seconds a run has taken, told once a second; the download first, while there is one. */
export function RunSeconds({ run, message }: { run: WorkRun; message: 'first.working' | 'run.working' }) {
  const t = useTranslations('teachAi');
  const [seconds, setSeconds] = useState(() => secondsOf(run));
  useEffect(() => pollAgain(() => setSeconds(secondsOf(run)), 1000 - ((Date.now() - run.startedAt) % 1000)), [run, seconds]);
  return run.downloadedMb === null ? t(message, { seconds }) : t('downloading', { mb: run.downloadedMb });
}

/** In the title bar: a job's run and its Stop, or what the last one left and the press that goes on. */
export function RunStatus({ work, agent, onStop, onGoOn }: { work: JobWork; agent: TeachAgent; onStop: () => void; onGoOn: () => void }) {
  const t = useTranslations('teachAi');
  const knownFailure = useKnownFailure();
  const label = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState(work.run);
  if (work.run && work.run !== last) setLast(work.run);
  const isShown = useBusyLabel(work.run !== null, label);
  const left = work.left.length;
  const failure = knownFailure(work.refusal) ?? t('run.failed', { agent: agent.name || 'AI' });
  return (
    <div ref={label} className="flex min-w-0 items-center gap-2">
      <LiveAnnouncer message={work.run ? t('run.started') : last && !work.failed ? t('run.ended') : ''} />
      {isShown && last ? (
        <>
          <p className="motion-swap-in min-w-0 truncate pr-1 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
            <RunSeconds run={last} message="run.working" />
          </p>
          <StopButton onStop={onStop} />
        </>
      ) : work.run === null && (work.failed || left > 0) ? (
        <>
          {work.failed ? (
            <p role="status" data-testid="teach-run-failed" className={cn('motion-swap-in flex min-w-0 items-center gap-1.5 pr-1 text-label leading-label text-[color:var(--color-text-primary)]')}>
              <TriangleAlert size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-status-danger)]" />
              <span title={failure} className="truncate">{failure}</span>
            </p>
          ) : null}
          {left > 0 && agent.state === 'ready' ? (
            <Button size="sm" variant="outline" className="flex-none tabular-nums" onClick={onGoOn} data-testid="teach-go-on">{t('run.goOn', { count: left })}</Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
