import { useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button, controlClass, LiveAnnouncer, RowDisclosure } from '@/shared/ui';
import { useBusyLabel } from '@/shared/ui/controls/use-busy-label';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { latestCases, progressLeft, progressOf, type JobWork, type NoAnswer } from '../model/job-work';
import type { TeachAgent } from '../model/use-teach-folder';
import { RunRepair } from './RunRepair';
import { ConnectAgent, StopRun, TERTIARY, useDeclinedWords, Working } from './teach-parts';
import { useRunFailure } from './use-run-failure';

/** Over the rows: what they are, how far a run is with its Stop, or what the last one left and the press that goes on. */
export function ListHead({ work, agent, onStop, onGoOn, onFind }: { work: JobWork; agent: TeachAgent; onStop: () => void; onGoOn: () => void; /** Makes cases up once more, after a try that brought none. */ onFind: () => void }) {
  const t = useTranslations('teachAi');
  const tTrouble = useTranslations('agentTalk.trouble');
  const readFailure = useRunFailure();
  const declinedWords = useDeclinedWords();
  const label = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState({ run: work.run, progress: progressOf(work) });
  if (work.run && work.run !== last.run) setLast({ run: work.run, progress: progressOf(work) });
  // A run that ends at once never shows its Stop.
  const isRunning = useBusyLabel(work.run !== null, label) && last.run !== null;
  // The run whose lines a person opened: the next one that fails starts closed.
  const [read, setRead] = useState<NoAnswer | null>(null);
  const failure = work.failed && work.run === null ? readFailure(work, t(work.cases.some((one) => one.result) ? 'run.failed' : 'first.failed', { agent: agent.name || 'AI' }))
    : work.declined && work.cases.length === 0 && work.run === null ? { sentence: declinedWords(work.declined.why), repair: null, raw: null } : null;
  const linesOpen = Boolean(failure?.raw) && work.noAnswer === read;
  const left = work.left.length;
  const count = latestCases(work).length;
  const goOn = left > 0 && agent.state === 'ready'
    ? <Button size="xs" variant="outline" className="flex-none" onClick={onGoOn} data-testid="teach-go-on">{t('run.goOn', { count: left })}</Button>
    : work.failed && work.madeUp && work.cases.length === 0 && agent.state === 'ready' ? <Button size="xs" variant="outline" className="flex-none" onClick={onFind}>{t('tryAgain')}</Button>
      : null;
  const says = isRunning && last.run!.downloadedMb !== null ? t('downloading', { mb: last.run!.downloadedMb })
    : work.madeUp ? t('made.count', { count })
      : isRunning ? t('run.progress', progressOf(work) ?? last.progress!)
        : left > 0 ? t('run.progress', progressLeft(work)) : t('results.heading', { count });
  // A run the person stopped has not ended what it was given: how far it came is said instead.
  const isCutShort = left > 0 && !work.madeUp;
  const announcer = <LiveAnnouncer message={work.run ? t('run.started') : last.run && !work.failed ? (isCutShort ? t('run.progress', progressLeft(work)) : t('run.ended')) : ''} />;

  if (failure && !isRunning) {
    return (
      <div ref={label} className="flex-none px-5 pt-3 pb-1.5">
        {announcer}
        <div role="status" data-testid="teach-run-failed" className="motion-swap-in flex items-start gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">
          <TriangleAlert size={ICON_SIZE.md} aria-hidden className="mt-0.75 flex-none text-[color:var(--color-status-warning)]" />
          <span className="min-w-0 break-words">{failure.sentence}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 pl-5.5 empty:hidden">
          {agent.state === 'missing' ? <ConnectAgent size="xs" variant="outline" /> : <RunRepair repair={failure.repair} size="xs" variant="outline">{goOn}</RunRepair>}
          {failure.raw ? (
            <button type="button" aria-expanded={linesOpen} aria-controls="teach-run-lines" onClick={() => setRead(linesOpen ? null : work.noAnswer)} data-testid="teach-run-lines" className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong' })}>
              {tTrouble('details')}
            </button>
          ) : null}
        </div>
        <RowDisclosure open={linesOpen} id="teach-run-lines" className="pt-2">
          <pre data-testid="teach-run-lines-text" className="max-h-60 overflow-y-auto whitespace-pre-wrap font-mono text-caption leading-caption text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{failure.raw}</pre>
        </RowDisclosure>
      </div>
    );
  }
  const isRealDone = !work.madeUp && work.cases.some((one) => one.result !== null);
  return (
    <div className="mt-2.5 mb-0.5 flex-none pr-3 pl-5">
      <div ref={label} className="flex min-h-7 items-center gap-2.5">
        {announcer}
        {isRunning && count === 0 ? <div className="min-w-0 flex-1"><Working run={last.run!} /></div> : <p data-testid="teach-head" className={cn(TERTIARY, 'min-w-0 flex-1 tabular-nums')}>{says}</p>}
        {isRunning ? <StopRun size="xs" onStop={onStop} /> : goOn}
      </div>
      {isRealDone ? <p data-testid="teach-until-quit" className={cn(TERTIARY, 'motion-swap-in pb-1.5 text-pretty')}>{t('results.untilQuit')}</p> : null}
    </div>
  );
}
