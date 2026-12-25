import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { Plug, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import type { JobList } from '@/shared/contract/organization';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { askForJob } from '@/shared/lib/organization/job-request';
import type { FolderRead } from '@/shared/lib/organization/use-folder-read';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { Button, buttonVariants, controlClass } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { StopButton } from '@/shared/ui/controls/stop-button';
import { Link } from '@/shared/ui/routing/link';
import { BAND_CELL, BAND_LEFT, BAND_LINE, BAND_PRESS, SECTION_WORD } from '@/shared/ui/surfaces/banded-body';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { AddByHandLink, WaitingSourceRows } from '@/widgets/organization-claim';

import { readingStep } from '../model/reading-progress';
import { composed, listedFiles } from '../model/start-body';

/** The columns follow the page, not the window: the open conversation narrows the page. */
const BAND = 'grid grid-cols-[18.75rem_minmax(0,1fr)] @[76rem]/organization-page:grid-cols-[22.5rem_minmax(0,1fr)] @[96rem]/organization-page:grid-cols-[25rem_minmax(0,1fr)]';
const COLUMN = 'grid grid-cols-[minmax(0,40rem)] px-8 @[76rem]/organization-page:px-10 @[96rem]/organization-page:grid-cols-[minmax(0,45rem)]';
const ROWS = 'pt-1 pb-2.5 @[76rem]/organization-page:pt-1.5 @[76rem]/organization-page:pb-3.5';
const TINT = 'relative isolate transition-shadow duration-[var(--motion-fast)] ease-[var(--motion-ease)] before:absolute before:inset-0 before:-z-10 before:bg-[color:var(--color-indigo-a06)] before:opacity-0 before:transition-opacity before:duration-[var(--motion-fast)] before:ease-[var(--motion-ease)]';
const OVER = 'ring-[color:var(--color-indigo-accent)] before:opacity-100';

/** At most this many jobs are named; Teach the AI has them all. */
const JOBS_SHOWN = 5;
/** Rows drawn before the rest fold; while a reading runs every file it was sent stands. */
const FILES_SHOWN = 5;
const FILES_SHOWN_READING = 8;

const GIVES = [['who', 'whoIs'], ['decisions', 'decisionsAre'], ['promises', 'promisesAre'], ['differ', 'differIs']] as const;

export interface StartReading {
  /** The files it was sent, in their order; `null` for one that ran on while the page was closed. */
  sent: readonly string[] | null;
  /** The composed paths of those it has read. */
  read: ReadonlySet<string>;
  /** How many documents it has written. */
  written: number;
  /** `ending`: the turn is over and the folder is read again. */
  phase: 'running' | 'asking' | 'stopping' | 'ending';
}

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
      className="mt-5 flex-none overflow-hidden rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)]"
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
        <div data-testid="organization-start-cell" className={cn(COLUMN, BAND_CELL, TINT, isOver && OVER, 'py-4')}>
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
        <div className={cn(COLUMN, BAND_LINE, 'py-3 @[76rem]/organization-page:py-3.5')}>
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
  const tTeach = useTranslations('teachAi');
  const tCard = useTranslations('workCard');
  const locale = useLocale();
  // A line that stands alone elsewhere ends without a full stop: it gets one when a sentence follows.
  const [stop, space] = locale === 'ja' || locale === 'zh' ? ['。', ''] : ['.', ' '];
  const inOne = (first: string | null, next: string | null) => (first && next ? `${first}${/[.。]$/u.test(first) ? '' : stop}${space}${next}` : first ?? next ?? '');

  const press = reading ? 'stop' : files === 0 ? 'add' : agentMissing ? 'connect' : 'read';
  const slot = usePressInPlace(press);

  const step = ({ sent, read, written }: StartReading & { sent: readonly string[] }) => {
    switch (readingStep({ sent: sent.length, read: read.size, written })) {
      case 'written': return t('readingWritten', { count: written });
      case 'allRead': return t('readingAllRead');
      case 'reading': return read.size > 0 ? t('start.readingProgress', { agent, count: sent.length, read: read.size }) : t('readingSources', { count: sent.length });
    }
  };
  const progress = (now: StartReading) => {
    if (now.phase === 'stopping') return tCard('turn.stoppingTitle', { agent });
    const { sent } = now;
    if (sent === null) return now.phase === 'asking' ? t('start.readingAsks', { agent }) : t('readingTitle');
    const next = files - sent.length;
    return inOne(now.phase === 'asking' ? t('start.readingAsks', { agent }) : step({ ...now, sent }), next > 0 ? t('start.waitNext', { count: next }) : null);
  };
  const says = isOver ? t('start.dropOver')
    : reading ? progress(reading)
      : files === 0 ? t(agentMissing ? 'start.copyOnlyNoAgent' : 'start.copyOnly')
        : agentMissing ? t('start.noReader')
          : blockedReason ?? inOne(toSend.length < waiting.length ? t('readScope', { count: toSend.length, rest: waiting.length - toSend.length }) : null, t('start.sentTo', { agent }));
  return (
    <div className="flex min-h-10 min-w-0 items-center gap-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {reading?.phase === 'running' ? <span aria-hidden className="motion-writing-dot" /> : null}
        <p id="organization-read-blocked" role="status" data-testid="organization-start-says" className={cn('min-w-0 text-body leading-body text-pretty', isOver ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>{says}</p>
      </div>
      <div {...slot} className="flex-none">
        {press === 'stop' ? <StopButton label={tTeach('stop')} testId="organization-stop" onStop={onStop} disabled={reading?.phase === 'stopping' || reading?.phase === 'ending'} />
          : press === 'add' ? <Button size="sm" aria-haspopup="dialog" disabled={rootPath === null} onClick={onAdd} data-testid="organization-add-sources-stage">{t('addSources')}</Button>
            : press === 'connect' ? (
              <Link {...AGENTS_CHAT_ADDRESS} data-testid="organization-agent-setup" className={buttonVariants({ size: 'sm' })}>
                <Plug size={ICON_SIZE.sm} aria-hidden />
                {t('start.connect')}
              </Link>
            ) : readPress}
      </div>
    </div>
  );
}

/**
 * The presses take turns in one place. When the one a person pressed gives way to the next, the focus
 * goes to that one, also after the dialog it had opened closes.
 */
function usePressInPlace(press: string) {
  const ref = useRef<HTMLDivElement>(null);
  const isHeld = useRef(false);
  const focus = useFocusIntent();
  const last = useRef(press);
  useEffect(() => {
    if (last.current === press) return;
    last.current = press;
    if (!isHeld.current) return;
    focus.focus(() => (document.activeElement?.closest('[role="dialog"]') ? null : ref.current?.querySelector<HTMLElement>('button, a')));
  }, [focus, press]);
  return {
    ref,
    onFocus: () => {
      isHeld.current = true;
    },
    onBlur: ({ target, relatedTarget }: FocusEvent<HTMLDivElement>) => {
      // A press that can no longer act loses the focus by itself.
      const isTaken = target.matches(':disabled') || relatedTarget?.closest('[role="dialog"]');
      if (!isTaken) isHeld.current = false;
    },
  };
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
      <div className={cn(COLUMN, ROWS)}>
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
