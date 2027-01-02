import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { WorktreeRow } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { useTickets } from '@/shared/lib/tickets/use-tickets';
import { useToast } from '@/shared/ui/toast/toast';
import { StateGlyph } from '@/widgets/work-monitor';

import { canBeChosen } from '../../../model/work/branch-choices';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { leftInRow, type LeftInRow } from '../../../model/work/left-to-do';
import { recentWorkOf, type RecentWork as Work, type TaskNow } from '../../../model/work/recent-work';
import { rowChecksOf, type RowChecks } from '../came/checks-seen';
import { useCheckWords } from '../came/use-check-words';
import { isUnread } from '../came/what-came';
import { LEFT_GLYPH, useLeftWords } from '../left/use-left-words';
import { Lines } from '../Lines';
import type { WorktreeForm } from '../new-worktree/use-worktree-form';
import { useWhen } from '../new-worktree/use-when';
import { FOCUS_CLASS } from '../work-classes';
import { BranchCard, TaskCard, TicketCard, type TaskCardProps } from './RecentCard';

const MOST_TO_GO_ON = 5;
const MOST_FINISHED = 4;
/** Names the notice that a sentence was replaced. */
const REPLACED = 'work-go-on-replaced';
const NOTHING: never[] = [];

/** A task as its row and its card show it. */
export interface RecentTask extends TaskNow, Omit<TaskCardProps, 'nowMs' | 'titleOf' | 'onOpen'> {
  task: StartedTask;
  changes: TaskChangesRead | null;
}

export interface RecentWorkProps {
  form: WorktreeForm;
  /** The worktrees this screen reads, of the form's project. */
  worktrees: readonly WorktreeRow[];
  /** Every task of the form's project. */
  tasks: readonly RecentTask[];
  /** What the last commits of a worktree are called, the newest first. */
  commitsOf: (worktree: string) => readonly string[];
  titleOf: (concept: string) => string;
  /** The keys go on to the sentence. */
  onChosen: () => void;
  onOpenTask: (task: StartedTask) => void;
  /** Which one is beside the list; it lives with the page, so opening a task and coming back finds it. */
  chosen: string | null;
  onChoose: (key: string) => void;
  nowMs: number;
}

/**
 * What was worked on last, and beside it what came of the chosen one. Choosing changes nothing; its button opens the task, or
 * fills the sentence with a ticket or a branch and starts nothing. A sentence the person wrote is replaced, never added to, and can be put back.
 */
export function RecentWork({ form, worktrees, tasks, commitsOf, titleOf, onChosen, onOpenTask, chosen, onChoose, nowMs }: RecentWorkProps) {
  const t = useTranslations('workStatus.startWork.start');
  const ofUndo = useTranslations('workStatus.startWork.keep');
  const toast = useToast();
  const latest = useRef({ form, toast });
  useEffect(() => {
    latest.current = { form, toast };
  });
  useEffect(() => () => latest.current.toast.dismiss(REPLACED), []);
  const [shownFirst, setShownFirst] = useState<string | null>(null);
  const { value: list, hasFailed } = useTickets(form.place, null);
  const branchThere = (name: string | null) => form.branches.choices?.find((choice) => choice.reference === `refs/heads/${name}` && canBeChosen(choice)) ?? null;
  const { toGoOn, finished } = recentWorkOf({ tickets: list?.kind === 'read' ? list.rows : NOTHING, worktrees: worktrees.filter(({ branch }) => branchThere(branch) !== null), tasks });
  const all = [...toGoOn, ...finished];
  // The list comes whole: rows that arrive one read after another would move under the hand.
  const isRead = (list !== undefined || hasFailed) && (tasks.length === 0 || tasks.some(({ hasLanded }) => hasLanded !== null));
  const newestKey = isRead ? all[0]?.key : undefined;
  // What came open by itself stays while the page is in sight. Whoever comes back meets the newest, unless they chose.
  if (shownFirst === null && newestKey !== undefined) setShownFirst(newestKey);
  const open = all.find(({ key }) => key === chosen) ?? all.find(({ key }) => key === shownFirst) ?? all[0];
  if (!isRead || open === undefined) return null;

  const wordsOf = (work: Work) => (work.is === 'ticket' ? t('goOnWords', { ticket: work.number, title: work.title }) : null);
  const fill = (work: Extract<Work, { is: 'ticket' | 'branch' }>) => {
    const { text, goesOnWith: before } = form.box;
    const isOwn = text.trim() !== '' && all.every((one) => wordsOf(one) !== text);
    const goesOnWith = branchThere(work.branch)?.reference ?? null;
    const words = wordsOf(work);
    form.edit({ text: words ?? (isOwn ? text : ''), goesOnWith, preview: null });
    if (work.is === 'ticket' && isOwn) {
      const putBack = () => {
        const now = latest.current.form;
        if (now.box.text === words && !now.isMaking) now.edit({ text, goesOnWith: before, preview: null });
      };
      toast.show(t('wordsReplaced', { ticket: work.number }), 'info', { label: ofUndo('undo'), onClick: putBack, undoes: true }, { offer: REPLACED });
    }
    onChosen();
  };
  const taskOf = (id: string) => tasks.find((task) => task.id === id)!;
  const rowOf = (work: Work, isFinished: boolean) => {
    const task = work.is === 'task' ? taskOf(work.task) : null;
    const name = task ? task.name : work.is === 'ticket' ? work.title : work.is === 'branch' ? work.branch : '';
    const says = task ? (task.changes?.kind === 'read' ? <Lines sum={task.changes.total} /> : null)
      : work.is === 'ticket' ? (work.points > 0 ? t('leftPoints', { count: work.points }) : null)
        : work.is === 'branch' && work.commits !== null ? t('goOnCommits', { count: work.commits }) : null;
    const checks = task?.end ? rowChecksOf(task.end.checks, task.changes, isUnread(task.end.came)) : null;
    return <Row key={work.key} work={work} name={name} isFinished={isFinished} left={task?.left ? leftInRow({ trees: [task.left] }) : null} checks={checks} says={says} isOpen={work.key === open.key} nowMs={nowMs} onChoose={() => onChoose(work.key)} />;
  };
  return (
    <section aria-label={t('recent')} data-testid="work-recent" className="@container/recent motion-swap-in mt-2.5 motion-reduce:[animation:none]">
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 @min-[52rem]/recent:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div data-recent-list className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <Group title={t('toGoOn')} works={toGoOn} most={MOST_TO_GO_ON} openKey={open.key} row={(work) => rowOf(work, false)} />
          <Group title={t('finished')} works={finished} most={MOST_FINISHED} openKey={open.key} row={(work) => rowOf(work, true)} />
        </div>
        {open.is === 'task' ? <TaskCard key={open.key} {...taskOf(open.task)} titleOf={titleOf} onOpen={() => onOpenTask(taskOf(open.task).task)} nowMs={nowMs} />
          : open.is === 'ticket' ? <TicketCard key={open.key} place={form.place} work={open} isBusy={form.isMaking} titleOf={titleOf} onGoOn={() => fill(open)} />
            : <BranchCard key={open.key} work={open} commits={commitsOf(open.worktree)} isBusy={form.isMaking} onGoOn={() => fill(open)} />}
      </div>
    </section>
  );
}

/** One kind of earlier work. The open one is in sight also where it is past the first ones. */
function Group({ title, works, most, openKey, row }: { title: string; works: readonly Work[]; most: number; openKey: string; row: (work: Work) => ReactNode }) {
  const t = useTranslations('workStatus.startWork.start');
  const titleId = useId();
  const [isWhole, setIsWhole] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  if (works.length === 0) return null;
  const shown = isWhole || works.findIndex(({ key }) => key === openKey) >= most ? works : works.slice(0, most);
  const hidden = works.length - shown.length;
  return (
    <div>
      <h3 id={titleId} className="flex h-8 items-center gap-2 px-3 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        {title}
        <span className="font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{works.length}</span>
      </h3>
      <ul ref={list} aria-labelledby={titleId}>{shown.map(row)}</ul>
      {hidden > 0 ? (
        <button
          type="button"
          data-testid="work-recent-more"
          onClick={() => {
            setIsWhole(true);
            // The button that was pressed goes.
            list.current?.querySelector<HTMLElement>('li:last-child button')?.focus({ preventScroll: true });
          }}
          className={cn('h-9 w-full rounded-card pl-9 text-left text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}
        >
          {t('more', { count: hidden })}
        </button>
      ) : null}
    </div>
  );
}

function Row({ work, name, isFinished, left, checks, says, isOpen, nowMs, onChoose }: { work: Work; name: string; isFinished: boolean; /** What the list says of the same task. */ left: LeftInRow | null; /** What stands against it, ahead of what is left to do, as in the list. */ checks: RowChecks | null; says: ReactNode; isOpen: boolean; nowMs: number; onChoose: () => void }) {
  const when = useWhen(nowMs);
  const leftWords = useLeftWords(left);
  const checkWords = useCheckWords();
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const rows = [...(event.currentTarget.closest('[data-recent-list]')?.querySelectorAll<HTMLButtonElement>('[data-recent-row]') ?? [])];
    const next = rows[rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)];
    event.preventDefault();
    next?.focus();
    next?.click();
  };
  return (
    <li>
      <button
        type="button"
        data-testid="work-recent-row"
        data-recent-row={work.key}
        aria-current={isOpen || undefined}
        title={name}
        onClick={onChoose}
        onKeyDown={onKeyDown}
        className={cn('flex h-10.5 w-full items-center gap-2.5 rounded-card px-3 text-left transition-colors', isOpen ? 'bg-[color:var(--color-raised)]' : 'hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}
      >
        <StateGlyph glyph={isFinished ? 'done' : left ? LEFT_GLYPH[left.is] : 'left'} isQuiet={isFinished} />
        <span className={cn('min-w-0 flex-1 truncate', work.is === 'branch' ? 'font-terminal text-terminal leading-code [font-variant-ligatures:none]' : 'text-body-lg leading-body-lg', isOpen && 'font-[var(--font-weight-emphasis)]', isFinished && !isOpen ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]')}>{name}</span>
        <span data-testid="work-recent-row-says" className={cn('max-w-1/2 flex-none truncate text-label leading-label tabular-nums', checks?.stands === 'failed' ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-secondary)]')}>{checks !== null ? checkWords.row(checks) : isFinished || leftWords === null ? says : leftWords}</span>
        <span className="min-w-16 flex-none text-right text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{when(work.atMs)}</span>
      </button>
    </li>
  );
}
