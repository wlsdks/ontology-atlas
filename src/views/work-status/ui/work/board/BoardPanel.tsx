import { useMemo, type ReactNode } from 'react';
import { ArrowRightToLine, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { ChecksSeen } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { newestStepOf, pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { type Monitor, PROBE, StateGlyph, useCommitAge } from '@/widgets/work-monitor';

import type { BoardLine } from '../../../model/board/board-lines';
import { changedFilesOf, changedFoldersOf, type ChangedFileLine } from '../../../model/board/changed-folders';
import { workStepsOf, type WorkStep } from '../../../model/board/work-steps';
import { workStoryOf } from '../../../model/board/work-story';
import { linesOf } from '../../../model/work/changed-parts';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { useLastWords } from '@/widgets/work-monitor';
import { checksBeside, rowChecksOf } from '../came/checks-seen';
import { useCheckWords } from '../came/use-check-words';
import { DoingNow, stepNowOf } from '../elsewhere/DoingNow';
import { useLettersAcross } from '../elsewhere/use-letters-across';
import { Lines } from '../Lines';
import { SessionAskCard, TaskAskCard } from './AskCard';
import { MeetingCard } from './MeetingCard';
import { Talks } from './Talks';
import { basename, boardGlyphOf, nowInkOf, useNowWords } from './use-now-words';
import { WorkStepsLine, type StepTone } from './WorkStepsLine';
import { WorkStory } from './WorkStory';

const MOST_FOLDERS = 8;
/** Up to so many files stand by name; more are counted by folder. */
const MOST_FILES = 8;
/** Beside a command on its ground: the ground's own room on both sides. */
const COMMAND_SIDES_PX = 40;
const HEADING_CLASS = 'text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';

/** After an answer the keyboard goes back to the row it was for, and the next one is an arrow away. */
const focusOpenRow = () => document.querySelector<HTMLElement>('[data-board-row][aria-current]')?.focus({ preventScroll: true });

function FileLine({ file: { path, lines }, when }: { file: ChangedFileLine; when: string | null }) {
  const name = basename(path);
  const folder = path.slice(0, -name.length - 1);
  return (
    <li title={path} className="flex h-12 items-center justify-between gap-4">
      <span className="grid min-w-0">
        <span className="truncate font-terminal text-terminal leading-terminal text-[color:var(--color-text-secondary)] [font-variant-ligatures:none]">{name}</span>
        {folder ? <span className="truncate text-label leading-label text-[color:var(--color-text-tertiary)] [direction:rtl] text-left"><bdi>{folder}</bdi></span> : null}
      </span>
      {lines ? <Lines sum={lines} /> : when ? <span className="flex-none text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{when}</span> : null}
    </li>
  );
}

interface BoardPanelProps {
  line: BoardLine;
  monitor: Monitor;
  changes: TaskChangesRead | null;
  /** What Atlas saw of the checks, which tells more than the steps of the last minutes. */
  checks: ChecksSeen | null;
  onChoose: (key: string) => void;
  /** Lays what this one and the line `key` made of the same files beside each other. */
  onCompare: (key: string) => void;
  onEnter: () => void;
}

/** One worktree: what the person has to do for it, how far it has come, what happened and where it changed files. */
export function BoardPanel({ line, monitor, changes, checks, onChoose, onCompare, onEnter }: BoardPanelProps) {
  const t = useTranslations('workStatus.board');
  const ago = useTranslations('workStatus.age');
  const age = useCommitAge();
  const say = useNowWords();
  const { box, probe, letters } = useLettersAcross<HTMLDivElement>(COMMAND_SIDES_PX);
  const { nowMs, trail, switches } = monitor;
  const row = line.agent?.row ?? null;
  const task = row?.kind === 'task' ? row.task : null;
  const session = row?.session ?? null;
  const agent = session?.agent ?? null;
  const activity = line.worktree ? monitor.activity.get(line.worktree.id) : undefined;

  const words = useLastWords(monitor.root, !task && agent?.tool === 'claudeCode' && switches.list && switches.words ? pidOfAgentKey(agent.key) : null);
  const request = task ? (task.title === line.name ? null : task.title) : (words?.request?.text ?? null);

  const pid = agent?.pid ?? null;
  const trailSteps = useMemo(() => (pid === null ? [] : [...trail.hands.values()].filter((hand) => hand.pid === pid).flatMap(({ steps }) => steps)), [trail.hands, pid]);
  const newest = agent ? newestStepOf(agent)?.step : null;
  const story = workStoryOf(line, activity, trailSteps, newest?.startedAtMs ?? null);
  const steps = workStepsOf(line, activity, monitor.hasRemote);
  const files: ChangedFileLine[] = changes?.kind === 'read' ? changes.files.map((file) => ({ path: file.path, lines: linesOf(file), atMs: null })) : activity ? changedFilesOf(activity) : [];
  const folders = changedFoldersOf(files.map(({ path }) => path));
  const fileCount = changes?.kind === 'read' ? changes.total.files : Math.max(files.length, activity?.committedCount ?? 0);
  const isByName = fileCount === files.length && files.length <= MOST_FILES;

  const isWaiting = line.group === 'asks';
  const isLive = isWaiting || line.group === 'works';
  const isDoingShown = line.group === 'works' && line.meets.length === 0 && agent !== null && stepNowOf(agent, nowMs) !== null;
  // Said once: the card above already tells what goes on.
  const isNowInStory = isLive && !isDoingShown;
  const checkWords = useCheckWords();
  const seen = checksBeside(checks, changes);
  const badChecks = line.group === 'left' ? rowChecksOf(checks, changes, true) : null;
  const isTestUnknown = line.group === 'left' && !(seen?.hasTests ?? story.some(({ is }) => is === 'tested'));
  const tone: StepTone = isWaiting ? 'waits' : boardGlyphOf(line) === 'works' ? 'works' : 'rests';
  const startedAtMs = story.find(({ is }) => is === 'started')?.atMs ?? null;
  const commits = line.worktree?.ahead ?? 0;
  const notes: Partial<Record<WorkStep, ReactNode>> = {
    start: startedAtMs === null ? null : ago('ago', { age: age(nowMs - startedAtMs) }),
    change: fileCount > 0 ? t('files', { count: fileCount }) : null,
    push: steps?.push === 'now' ? (isWaiting ? t('step.yours') : t('now.leftCommits', { count: commits })) : null,
  };
  const newestWord = newest?.line.words[0];
  // The card says whom it meets; what it does itself is said here.
  const now = line.now.is === 'meets' ? line.now.at : line.now;
  const nowDetail = now.is === 'does' && newest && newestWord ? (now.does === 'edits' || now.does === 'reads' ? basename(newestWord) : newest.line.description) : null;
  const goesTo = row === null ? (line.worktree?.branch && !line.worktree.mainCheckout && !line.worktree.missing ? 'goOn' : null) : task || agent?.terminal === 'atlas' ? 'terminal' : 'open';

  return (
    <section aria-label={line.name} data-testid="board-panel" data-line={line.key} className="@container/panel min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div ref={box} key={line.key} className="motion-swap-in relative grid grid-cols-[minmax(0,1fr)] gap-8 px-7.5 pb-8 pt-6 motion-reduce:[animation:none]">
        <span ref={probe} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 whitespace-pre font-terminal text-terminal">{PROBE}</span>
        <header className="flex items-start gap-6">
          <div className="min-w-0 flex-1">
            <h2 title={line.worktree?.branch ?? undefined} className="line-clamp-2 text-question leading-question font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{line.name}</h2>
            {request ? <p data-testid="board-request" title={request} className="mt-1.5 line-clamp-2 break-keep wrap-anywhere text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{request}</p> : null}
          </div>
          {goesTo ? (
            <Button size="sm" variant="fill" data-testid="board-enter" data-goes-to={goesTo} className="min-w-28 flex-none" onClick={onEnter}>
              {goesTo === 'terminal' ? <SquareTerminal size={ICON_SIZE.md} aria-hidden /> : goesTo === 'goOn' ? null : <ArrowRightToLine size={ICON_SIZE.md} aria-hidden />}
              {t(`goes.${goesTo}`)}
            </Button>
          ) : null}
        </header>
        {isLive || line.meets.length > 0 ? (
          <div className="grid gap-3 empty:hidden *:-mx-4">
            {isWaiting && task ? <TaskAskCard key={task.id} task={task} session={session} monitor={monitor} focusBelow={focusOpenRow} onEnter={onEnter} /> : isWaiting && session ? <SessionAskCard session={session} monitor={monitor} onAnswer={null} /> : null}
            {line.meets.length > 0 ? <MeetingCard meets={line.meets} nowMs={nowMs} onCompare={onCompare} onGoTo={onChoose} /> : null}
            {isDoingShown ? <DoingNow agent={agent!} nowMs={nowMs} letters={letters} /> : null}
          </div>
        ) : null}
        {steps ? <WorkStepsLine steps={steps} tone={tone} notes={notes} /> : null}
        <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-8 @min-[44rem]/panel:grid-cols-[minmax(0,1fr)_18.25rem]', steps && 'border-t border-[color:var(--color-divider)] pt-6')}>
          <section aria-label={t('story')}>
            <h3 className={cn(HEADING_CLASS, 'mb-2 flex items-baseline gap-3')}>{t('story')}{badChecks ? <span data-testid="board-checks" className={cn('text-body leading-body font-normal', badChecks.stands === 'failed' ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-secondary)]')}>{checkWords.row(badChecks)}</span> : isTestUnknown ? <span data-testid="board-tests-unknown" className="text-body leading-body font-normal text-[color:var(--color-text-tertiary)]">{t('testsUnknown')}</span> : null}</h3>
            <WorkStory
              now={isNowInStory ? { mark: <StateGlyph glyph={boardGlyphOf(line)} />, words: isWaiting ? t('event.asks') : say(now, nowMs), detail: nowDetail, ink: isWaiting ? nowInkOf(line) : undefined } : null}
              events={story}
              nowMs={nowMs}
            />
          </section>
          {folders.length > 0 || line.talks.length > 0 ? <div className="grid content-start gap-8">
          {line.talks.length > 0 ? (
            <section aria-label={t('talks.name')} data-testid="board-talks">
              <h3 className={cn(HEADING_CLASS, 'mb-2 flex items-baseline justify-between gap-4')}>{t('talks.name')}<span className="flex-none text-body leading-body font-normal text-[color:var(--color-text-tertiary)]">{t('talks.since')}</span></h3>
              <Talks talks={line.talks} nowMs={nowMs} onGoTo={onChoose} />
            </section>
          ) : null}
          {folders.length > 0 ? (
            <section aria-label={t('places')} data-testid="board-places">
              <h3 className={cn(HEADING_CLASS, 'mb-2 flex items-center justify-between gap-4')}>{t('places')}{changes?.kind === 'read' ? <Lines sum={changes.total} /> : null}</h3>
              <ul>
                {isByName ? files.map((file) => <FileLine key={file.path} file={file} when={file.atMs === null ? null : ago('ago', { age: age(Math.max(0, nowMs - file.atMs)) })} />) : folders.slice(0, MOST_FOLDERS).map(({ name, files }) => (
                  <li key={name} className="flex h-12 items-center justify-between gap-4">
                    <span title={name || undefined} className={cn('truncate', name ? 'font-terminal text-terminal leading-terminal text-[color:var(--color-text-secondary)] [font-variant-ligatures:none]' : 'text-body leading-body text-[color:var(--color-text-secondary)]')}>{name || t('topFolder')}</span>
                    <span className="flex-none text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{t('files', { count: files })}</span>
                  </li>
                ))}
              </ul>
              {!isByName && folders.length > MOST_FOLDERS ? <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('morePlaces', { count: folders.length - MOST_FOLDERS })}</p> : null}
            </section>
          ) : null}
          </div> : null}
        </div>
      </div>
    </section>
  );
}
