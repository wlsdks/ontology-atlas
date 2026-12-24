import { useEffect, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { Button, LiveAnnouncer } from '@/shared/ui';
import { useBusyLabel } from '@/shared/ui/controls/use-busy-label';
import { DisclosureMark } from '@/shared/ui/controls/row-disclosure';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { latestCases, progressOf, waitsForRedo, type JobWork, type Progress, type WorkRun } from '../model/job-work';
import type { TeachAgent } from '../model/use-teach-folder';
import { ConnectAgent, StopButton } from './teach-parts';
import { RunRepair } from './RunRepair';
import type { RunFailure } from './use-run-failure';

/** Where the program's own lines open, under the title bar. */
export const LINES_ID = 'teach-run-lines';

/** Which second of the run it is, from the first: each tick is a new number, so the next one is always waited for. */
const secondsOf = (run: WorkRun) => Math.max(0, Math.floor((Date.now() - run.startedAt) / 1000)) + 1;

/** How far a run is and the seconds it has taken, told once a second; the download first, while there is one. */
export function RunSeconds({ run, progress = null }: { run: WorkRun; /** `null` while the run has no job yet. */ progress?: Progress | null }) {
  const t = useTranslations('teachAi');
  const [seconds, setSeconds] = useState(() => secondsOf(run));
  useEffect(() => pollAgain(() => setSeconds(secondsOf(run)), 1000 - ((Date.now() - run.startedAt) % 1000)), [run, seconds]);
  if (run.downloadedMb !== null) return t('downloading', { mb: run.downloadedMb });
  if (!progress) return t('first.working', { seconds });
  return progress.of === 1 ? t('run.workingOne', { seconds }) : t('run.working', { ...progress, seconds });
}

/** In the title bar: a job's run and its Stop, or what the last one left and the press that goes on. */
export function RunStatus({ work, agent, failure, linesOpen, onLines, onStop, onGoOn }: {
  work: JobWork;
  agent: TeachAgent;
  /** Why the last run ended early; `null` when it did not. */
  failure: RunFailure | null;
  linesOpen: boolean;
  onLines: () => void;
  onStop: () => void;
  onGoOn: () => void;
}) {
  const t = useTranslations('teachAi');
  const tTrouble = useTranslations('acpChat.trouble');
  const label = useRef<HTMLDivElement>(null);
  const progress = progressOf(work);
  const [last, setLast] = useState({ run: work.run, progress });
  if (work.run && (work.run !== last.run || progress?.done !== last.progress?.done)) setLast({ run: work.run, progress });
  const isShown = useBusyLabel(work.run !== null, label);
  // One case that already holds its own press to be done again needs no second one here.
  const only = work.left.length === 1 ? work.cases.find((one) => one.id === work.left[0]) : undefined;
  const isInSight = only !== undefined && (work.earlierOpen || latestCases(work).includes(only));
  const left = isInSight && waitsForRedo(work, only) ? 0 : work.left.length;
  return (
    <div ref={label} className="flex min-w-0 items-center gap-2">
      <LiveAnnouncer message={work.run ? t('run.started') : last.run && !work.failed ? t('run.ended') : ''} />
      {isShown && last.run ? (
        <>
          <p className="motion-swap-in min-w-0 truncate pr-1 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
            <RunSeconds run={last.run} progress={last.progress} />
          </p>
          <StopButton onStop={onStop} />
        </>
      ) : work.run === null && (failure || left > 0) ? (
        <>
          {failure ? (
            <p role="status" data-testid="teach-run-failed" className={cn('motion-swap-in flex min-w-0 items-center gap-1.5 pr-1 text-label leading-label text-[color:var(--color-text-primary)]')}>
              <TriangleAlert size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-status-danger)]" />
              <span title={failure.sentence} className="truncate">{failure.sentence}</span>
            </p>
          ) : null}
          {failure?.raw ? (
            <button type="button" aria-expanded={linesOpen} aria-controls={LINES_ID} onClick={onLines} data-testid="teach-run-lines" className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong' }), 'flex-none gap-1.5')}>
              <DisclosureMark open={linesOpen} />
              {tTrouble('details')}
            </button>
          ) : null}
          {failure && agent.state === 'missing' ? <ConnectAgent /> : (
            <RunRepair repair={failure?.repair ?? null} variant="outline" onSignedIn={onGoOn}>
              {left > 0 && agent.state === 'ready' ? (
                <Button size="sm" variant="outline" className="flex-none" onClick={onGoOn} data-testid="teach-go-on">{t('run.goOn', { count: left })}</Button>
              ) : null}
            </RunRepair>
          )}
        </>
      ) : null}
    </div>
  );
}
