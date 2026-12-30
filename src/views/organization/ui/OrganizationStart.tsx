import { useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { JobList } from '@/shared/contract/organization';
import { cn } from '@/shared/lib/cn';
import { askForJob } from '@/shared/lib/organization/job-request';
import type { FolderRead } from '@/shared/lib/organization/use-folder-read';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { Button, buttonVariants, controlClass } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { Link } from '@/shared/ui/routing/link';
import { areaClass } from '@/shared/ui/surfaces/area';
import { BAND_CELL, BAND_LEFT, BAND_LINE, BAND_PRESS, SECTION_WORD } from '@/shared/ui/surfaces/banded-body';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { AddByHandLink, WaitingSourceRows } from '@/widgets/organization-claim';

import { composed, listedFiles } from '../model/start-body';
import { ConnectAgent, StopReading, usePressInPlace, useReadingWords, type StartReading } from './reading-press';

/** The columns follow the page, not the window: the open conversation narrows the page. */
const BAND = 'grid grid-cols-[18.75rem_minmax(0,1fr)] @[76rem]/organization-page:grid-cols-[22.5rem_minmax(0,1fr)] @[96rem]/organization-page:grid-cols-[25rem_minmax(0,1fr)]';
const COLUMN = 'grid grid-cols-[minmax(0,40rem)] px-8 @[76rem]/organization-page:px-10 @[96rem]/organization-page:grid-cols-[minmax(0,45rem)]';
/** A line that ends in a press, which stands at the card's end. */
const TO_END = 'grid-cols-[minmax(0,1fr)] pr-5 @[76rem]/organization-page:pr-5 @[96rem]/organization-page:grid-cols-[minmax(0,1fr)]';
const ROWS = 'pt-1 pb-2.5 @[76rem]/organization-page:pt-1.5 @[76rem]/organization-page:pb-3.5';
const TINT = 'relative isolate transition-shadow duration-[var(--motion-fast)] ease-[var(--motion-ease)] before:absolute before:inset-0 before:rounded-[inherit] before:-z-10 before:bg-[color:var(--color-indigo-a06)] before:opacity-0 before:transition-opacity before:duration-[var(--motion-fast)] before:ease-[var(--motion-ease)]';
const OVER = 'ring-[color:var(--color-indigo-accent)] before:opacity-100';

/** At most this many jobs are named; Teach the AI has them all. */
const JOBS_SHOWN = 5;
/** Rows drawn before the rest fold; while a reading runs every file it was sent stands. */
const FILES_SHOWN = 5;
const FILES_SHOWN_READING = 8;

const GIVES = [['who', 'whoIs'], ['decisions', 'decisionsAre'], ['promises', 'promisesAre'], ['differ', 'differIs']] as const;

interface Props {
  rootPath: string | null;
  /** What the agent that reads is called. */
  agent: string;
  agentMissing: boolean;
  /** Why no reading can begin now. */
  blockedReason: string | null;
  /** The files no agent has read. */
  waiting: readonly string[];
  /** Those of them one press sends, in their order. */
  toSend: readonly string[];
  /** Any turn of this folder runs. */
  isBusy: boolean;
  reading: StartReading | null;
  /** A file is held over the window. */
  isOver: boolean;
  jobs: FolderRead<JobList>;
  /** The press that sends `toSend`. */
  readPress: ReactNode;
  onAdd: () => void;
  onOpen: (path: string) => void;
  onStop: () => void;
}

/**
 * Organization before anything was read: the sources with what becomes of them and the one next
 * press, what reading gives, and the jobs taught in the same folder. It draws; the page holds the state.
 */
export function OrganizationStart(props: Props) {
  const { rootPath, waiting, toSend, isBusy, reading, isOver, jobs, onAdd, onOpen } = props;
  const t = useTranslations('organization');
  const files = listedFiles(reading?.sent ?? toSend, waiting);
  const [atFirst] = useState(() => new Set(files));
  const [count, setCount] = useState(files.length);
  const { hostRef, capture } = useSwapHeight(count);
  if (count !== files.length) {
    setCount(files.length);
    capture();
  }
  const sent = new Set((reading?.sent ?? []).map(composed));
  const stateOf = (source: string) => {
    if (!reading?.sent) return 'waits';
    if (!sent.has(composed(source))) return 'next';
    return reading.read.has(composed(source)) ? 'read' : 'waits';
  };
  const hasFiles = files.length > 0;
  const hasJobs = jobs.value !== null || jobs.failed;
  return (
    <div
      ref={hostRef}
      data-testid="organization-empty"
      data-organization-reading={reading ? true : undefined}
      // In the page's column, not at the sheet's edges, so it takes no space of its own around it.
      className={cn(areaClass({ top: 'bar', left: 'pane', right: 'pane' }), 'mt-5 mb-0 flex-none')}
    >
      <section aria-labelledby="organization-start-sources" className={BAND}>
        <div className={cn(BAND_LEFT, hasFiles ? 'pt-4.75' : 'pt-5.25')}>
          <h2 id="organization-start-sources" className={cn(SECTION_WORD, 'tabular-nums')}>{hasFiles ? t('start.sourcesCount', { count: files.length }) : t('start.sources')}</h2>
          {hasFiles ? (
            <button type="button" aria-haspopup="dialog" disabled={rootPath === null} onClick={onAdd} data-testid="organization-add-sources" className={cn(BAND_PRESS, 'mt-1.5 gap-1.5')}>
              <Plus size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
              {t('addSources')}
            </button>
          ) : null}
        </div>
        <div data-testid="organization-start-cell" className={cn(COLUMN, BAND_CELL, TINT, isOver && OVER, 'rounded-tr-panel py-4')}>
          <div className="flex min-h-[4.9375rem] min-w-0 flex-col @[76rem]/organization-page:min-h-[6.375rem]">
            {hasFiles ? (
              <WaitingSourceRows
                rootPath={rootPath}
                sources={files}
                label={t(reading ? 'start.sources' : 'start.waitingList')}
                onOpen={onOpen}
                stateOf={reading ? stateOf : undefined}
                shown={reading ? FILES_SHOWN_READING : FILES_SHOWN}
                isNew={(source) => !atFirst.has(source)}
                className="-mx-2.5 -my-1.75"
              />
            ) : (
              <div className="text-body-lg leading-[1.4375rem] text-pretty text-[color:var(--color-text-quaternary)]">
                <p>{t('start.dropHere')}</p>
                <p>{t('start.typeShort')}</p>
              </div>
            )}
          </div>
        </div>
        <div className={cn(BAND_LEFT, BAND_LINE)} />
        <div className={cn(COLUMN, TO_END, BAND_LINE, 'py-3 @[76rem]/organization-page:py-3.5')}>
          <NextAct {...props} files={files.length} />
        </div>
      </section>
      <section aria-labelledby="organization-start-gives" className={BAND}>
        <div className={cn(BAND_LEFT, hasJobs && BAND_LINE, 'pt-3.75 @[76rem]/organization-page:pt-4.75')}>
          <h2 id="organization-start-gives" className={SECTION_WORD}>{t('start.gives')}</h2>
          {isBusy ? null : <AddByHandLink rootPath={rootPath} kind="unit" look="quiet" testId="organization-add-by-hand" />}
        </div>
        <dl className={cn(COLUMN, hasJobs && BAND_LINE, ROWS)}>
          {GIVES.map(([name, words]) => (
            <div key={name} className="grid grid-cols-[8rem_minmax(0,1fr)] items-baseline gap-x-4 py-1.75 @[76rem]/organization-page:grid-cols-[10rem_minmax(0,1fr)] @[76rem]/organization-page:gap-x-6 @[76rem]/organization-page:py-2.25">
              <dt className="text-body leading-body-lg text-[color:var(--color-text-tertiary)]">{t(`start.${name}`)}</dt>
              <dd className="min-w-0 text-body-lg leading-body-lg text-pretty text-[color:var(--color-text-secondary)]">{t(`start.${words}`)}</dd>
            </div>
          ))}
        </dl>
      </section>
      {hasJobs && rootPath !== null ? <Jobs rootPath={rootPath} read={jobs} /> : null}
    </div>
  );
}

/** One sentence on what becomes of the files, and the one press that is next. */
function NextAct({ rootPath, agent, agentMissing, blockedReason, waiting, toSend, reading, isOver, files, readPress, onAdd, onStop }: Props & { files: number }) {
  const t = useTranslations('organization');
  const words = useReadingWords(agent);
  const press = reading ? 'stop' : files === 0 ? 'add' : agentMissing ? 'connect' : 'read';
  const slot = usePressInPlace(press);
  const says = isOver ? t('start.dropOver')
    : reading ? words.progress(reading, files)
      : files === 0 ? t(agentMissing ? 'start.copyOnlyNoAgent' : 'start.copyOnly')
        : agentMissing ? t('start.noReader')
          : blockedReason ?? words.inOne(toSend.length < waiting.length ? t('readScope', { count: toSend.length, rest: waiting.length - toSend.length }) : null, t('start.sentTo', { agent }));
  return (
    <div className="flex min-h-10 min-w-0 items-center gap-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {reading?.phase === 'running' ? <span aria-hidden className="motion-writing-dot" /> : null}
        <p id="organization-read-blocked" role="status" data-testid="organization-start-says" className={cn('min-w-0 text-body leading-body text-pretty', isOver ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>{says}</p>
      </div>
      <div {...slot} className="flex-none">
        {reading ? <StopReading reading={reading} onStop={onStop} />
          : press === 'add' ? <Button size="sm" aria-haspopup="dialog" disabled={rootPath === null} onClick={onAdd} data-testid="organization-add-sources-stage">{t('addSources')}</Button>
            : press === 'connect' ? <ConnectAgent /> : readPress}
      </div>
    </div>
  );
}

/** The jobs taught in this folder, which need no source: each opens in Teach the AI. */
function Jobs({ rootPath, read }: { rootPath: string; read: FolderRead<JobList> }) {
  const t = useTranslations('organization');
  const tTeach = useTranslations('teachAi');
  const jobs = read.value?.jobs ?? [];
  const notRead = read.value?.notRead.length ?? 0;
  const hasJobs = jobs.length > 0;
  const says = read.failed ? tTeach('readFailed') : notRead > 0 ? tTeach('jobs.notRead', { count: notRead }) : t('start.noJobs');
  const outline = buttonVariants({ size: 'sm', variant: 'outline' });
  return (
    <section aria-labelledby="organization-start-jobs" data-testid="organization-start-jobs" className={BAND}>
      <div className={cn(BAND_LEFT, hasJobs ? 'pt-3.75 @[76rem]/organization-page:pt-4.25' : 'pt-5 @[76rem]/organization-page:pt-5.5')}>
        <h2 id="organization-start-jobs" className={cn(SECTION_WORD, 'tabular-nums')}>{hasJobs ? t('start.jobsCount', { count: jobs.length }) : t('start.jobs')}</h2>
      </div>
      <div className={cn(COLUMN, TO_END, ROWS)}>
        {hasJobs ? (
          <div className="min-w-0">
            <p className="pt-2.25 pb-0.75 text-body leading-body text-[color:var(--color-text-tertiary)] @[76rem]/organization-page:pb-1.25">{t('start.jobsUsable')}</p>
            <ul className="-mx-2.5">
              {jobs.slice(0, JOBS_SHOWN).map(({ jobPath, name }) => (
                <li key={jobPath}>
                  <Link
                    to="/$locale/teach/"
                    title={name}
                    onClick={() => askForJob(rootPath, jobPath)}
                    data-testid="organization-start-job"
                    className={controlClass({ shape: 'row', size: 'md', tone: 'strong', hoverSurface: 'lift', className: 'min-h-8 gap-2.5 py-1 text-body-lg leading-body-lg @[76rem]/organization-page:min-h-9' })}
                  >
                    <AtlasIcon name="teach" size={ICON_SIZE.lg} className="flex-none text-[color:var(--color-text-tertiary)]" />
                    <span className="min-w-0 truncate">{name}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {jobs.length > JOBS_SHOWN ? <Link to="/$locale/teach/" data-testid="organization-start-all-jobs" className={cn(BAND_PRESS, 'my-1.25 tabular-nums')}>{t('start.showAll', { count: jobs.length })}</Link> : null}
          </div>
        ) : (
          <div className="mt-2 flex min-h-8 min-w-0 items-center gap-4">
            <p className="min-w-0 flex-1 text-body leading-body text-pretty text-[color:var(--color-text-secondary)]">{says}</p>
            {read.failed ? <Button size="sm" variant="outline" className="flex-none" onClick={read.retry}>{t('readAgain')}</Button>
              : <Link to="/$locale/teach/" data-testid="organization-start-teach" className={cn(outline, 'flex-none')}>{notRead > 0 ? tTeach('title') : t('start.teachJob')}</Link>}
          </div>
        )}
      </div>
    </section>
  );
}
