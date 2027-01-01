import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { useIsComputerPanelOpen } from '@/shared/lib/work-status/bar-panels';
import { Button } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { Area } from '@/shared/ui/surfaces/area';
import { CleanupSeat, type Monitor, type WorkRow } from '@/widgets/work-monitor';

import { boardOf, type BoardAgent, type BoardGroupKey, type BoardLine } from '../../../model/board/board-lines';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { FOCUS_CLASS } from '../work-classes';
import { BoardList } from './BoardList';
import type { ChecksSeen } from '@/shared/contract/task-asks';
import { BoardPanel } from './BoardPanel';
import { ComparePanel, type Comparison } from './ComparePanel';

const CONFLICTS_SEARCH = { view: 'conflicts' } as const;

/** The line that was open last: whoever goes to its terminal and comes back finds it open. */
let lastChosen: string | null = null;

export interface BoardStageProps {
  monitor: Monitor;
  agents: readonly BoardAgent[];
  /** Worktrees that change the same lines, committed or not. */
  conflicts: number;
  notice: ReactNode;
  changesOf: (row: WorkRow) => TaskChangesRead | null;
  /** What Atlas saw of the checks of a task. */
  checksOf: (row: WorkRow) => ChecksSeen | null;
  /** The project of a task that is another one's than the board's. */
  projectOf: (row: WorkRow) => string | null;
  /** Goes to the agent's terminal, or to what is known of an agent in another app. */
  onEnter: (row: WorkRow) => void;
  /** Hands a branch that nobody works on to an agent. */
  onGoOn: (branch: string) => void;
  onNew: () => void;
}

/** Every worktree at once, and the chosen one whole: who needs the person, who works, what is left to merge. */
export function BoardStage({ monitor, agents, conflicts, notice, changesOf, checksOf, projectOf, onEnter, onGoOn, onNew }: BoardStageProps) {
  const t = useTranslations('workStatus');
  const isComputerOpen = useIsComputerPanelOpen();
  const { worktrees, activity, pulse, hasNoBase, hasRemote, nowMs, selected, reading } = monitor;
  const groups = boardOf({ agents, worktrees, activity, pulse, hasNoBase, hasRemote, nowMs });
  const lines = groups.flatMap((group) => group.lines);
  const [chosen, setChosen] = useState<string | null>(lastChosen);
  const [comparing, setComparing] = useState<(Comparison & { line: string; other: string }) | null>(null);
  /** The press that opened the comparison has the keyboard again once it is closed. */
  const returnsTo = useRef<string | null>(null);
  const choose = (key: string) => {
    setComparing(null);
    lastChosen = key;
    setChosen(key);
  };
  // Settled once: a request that comes later goes to the top of the list, never under the eyes of who reads another line.
  const isChosenThere = lines.some(({ key }) => key === chosen);
  if (!reading && !isChosenThere && lines.length > 0) {
    const ofSession = selected && lines.find(({ agent }) => agent?.row.session?.key === selected.key);
    setChosen((ofSession ?? lines[0]!).key);
  }
  const open = lines.find(({ key }) => key === chosen) ?? null;
  const compare = (other: string) => {
    const meeting = open?.meets.find(({ key }) => key === other);
    const [here, there] = [open?.worktree, lines.find(({ key }) => key === other)?.worktree];
    if (open && meeting && here && there) setComparing({ line: open.key, other, here: { name: open.name, folder: here.path }, there: { name: meeting.name, folder: there.path }, files: meeting.files });
  };
  const closeComparison = () => {
    returnsTo.current = comparing?.other ?? null;
    setComparing(null);
  };
  useLayoutEffect(() => {
    if (comparing || returnsTo.current === null) return;
    const press = document.querySelector<HTMLElement>(`[data-compares="${CSS.escape(returnsTo.current)}"]`) ?? document.querySelector<HTMLElement>('[data-board-row][aria-current]');
    returnsTo.current = null;
    press?.focus({ preventScroll: true });
  }, [comparing]);
  const enter = ({ agent, worktree }: BoardLine) => {
    if (agent) onEnter(agent.row);
    else if (worktree?.branch && !worktree.mainCheckout && !worktree.missing) onGoOn(worktree.branch);
  };
  const conflictsAt = groups.find(({ key }) => key === 'left')?.key ?? groups[0]?.key;
  const asideOf = (key: BoardGroupKey) =>
    conflicts > 0 && key === conflictsAt ? <Link {...DESTINATION_ADDRESS.architecture} search={CONFLICTS_SEARCH} data-testid="work-status-conflicts" className={cn('ml-auto flex-none rounded-chip pl-4 font-[var(--font-weight-emphasis)] text-[color:var(--color-status-warning)] underline-offset-4 hover:underline', FOCUS_CLASS)}>{t('header.conflicts', { count: conflicts })}</Link> : null;
  const isBare = lines.length === 0;
  return (
    <section aria-label={t('board.name')} data-testid="work-place" className="motion-swap-in flex min-h-0 min-w-0 flex-1 motion-reduce:[animation:none]">
      {isBare ? (
        <Area left="sheet" right="sheet" className="flex-1">
          {notice}
          <div className="grid flex-1 place-content-center justify-items-center gap-4 px-6 text-center">
            <p data-testid="board-bare" className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{worktrees.length === 0 ? t('computer.verdict.first') : t('board.bare')}</p>
            {worktrees.length === 0 ? null : <Button size="sm" data-testid="board-new" onClick={onNew}>{t('startWork.new')}</Button>}
          </div>
        </Area>
      ) : (
        <>
          <div className="@container/board flex w-[clamp(26rem,42%,45.25rem)] flex-none flex-col">
            {notice}
            <BoardList groups={groups} chosen={open?.key ?? null} nowMs={nowMs} projectOf={({ agent }) => (agent ? projectOf(agent.row) : null)} asideOf={asideOf} onChoose={({ key }) => choose(key)} onEnter={enter} />
          </div>
          <Area left="pane" right="sheet" className="flex-1">{open && comparing?.line === open.key && monitor.root !== null ? (
            <ComparePanel key={comparing.other} root={monitor.root} comparison={comparing} filesNow={open.meets.find(({ key }) => key === comparing.other)?.files ?? []} onClose={closeComparison} />
          ) : open ? <BoardPanel line={open} monitor={monitor} changes={open.agent ? changesOf(open.agent.row) : null} checks={open.agent ? checksOf(open.agent.row) : null} onChoose={choose} onCompare={compare} onEnter={() => enter(open)} /> : null}</Area>
        </>
      )}
      {/* The panel of this computer draws the same one while it stands. */}
      {isComputerOpen ? null : <CleanupSeat />}
    </section>
  );
}
