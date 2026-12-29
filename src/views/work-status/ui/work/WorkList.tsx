import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AppWindow, Plus, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { newWorktreeKeyWords } from '@/shared/lib/keyboard/new-worktree-key';

import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { RowStanding } from '../../model/talk/row-standing';
import type { TaskChangesRead } from '../../model/work/changes-reader';
import { inHeldOrder, isOnlyRunning, type ListRow, type Monitor, useFrozen, waitsForPerson, type WorkRow, type WorkRows } from '@/widgets/work-monitor';
import { NEW_TASK, type DeskState } from '../../model/work/work-desk';
import type { RowCame } from './came/what-came';
import { TakenOffRow } from './TakenOffRow';
import { lostPlaceOf } from './use-place-words';
import type { TaskSpell } from './TaskState';
import { useHandHold } from './use-hand-hold';
import { ListHead } from './list/ListHead';
import { foldedProjects, listGrouping, listShowsOutside, listShowsResting } from './list/list-view';
import { projectGroupsOf, type ProjectGroup } from './list/project-groups';
import { ProjectHead } from './list/ProjectHead';
import type { TaskProject } from '../../model/work/task-projects';
import { RAISED_CLASS, rowClass, rowPressClass } from './work-classes';
import { WorkRowItem } from './WorkRowItem';
import { WorktreeCard } from './worktree-card/WorktreeCard';

export interface WorkListProps {
  monitor: Monitor;
  list: WorkRows;
  /** The row whose content is shown beside the list; `null` while the box is. */
  chosen: string | null;
  /** What the conversation beside the list says of its row. */
  standsOf: (row: WorkRow) => RowStanding | null;
  /** What came of a task, for its row. */
  cameOf: (row: WorkRow) => RowCame | null;
  isNewShown: boolean;
  /** The projects a task can start in, in their folder's order. */
  projects: readonly TaskProject[];
  /** The one whose own folder fills the page with its terminals, which stand beside no task. */
  openFolder: string | null;
  branchOf: (project: string) => string | null;
  onOpenFolder: (project: string) => void;
  onChooseFolder: () => void;
  /** The task whose stage offers Continue itself. */
  continuesThere: string | null;
  state: Pick<DeskState, 'endedAtMs' | 'refusal' | 'stopping' | 'takenOffAtMs'>;
  spellOf: (row: WorkRow) => TaskSpell;
  nameOf: (row: WorkRow) => string;
  /** What the project of a repository is called. */
  projectNameOf: (repository: string) => string;
  /** The account of an agent where it has several, else what the agent is called. */
  agentNameOf: (row: WorkRow) => string | null;
  changesOf: (task: StartedTask) => TaskChangesRead | null;
  /** What the screen says of its own reads, at the list's foot. */
  notice: ReactNode;
  /** In the project whose own button was pressed. */
  onNew: (project?: string) => void;
  onChoose: (row: WorkRow) => void;
  onContinue: (task: string) => void;
  onPutBack: (task: string) => void;
  /** A task taken off the list can no longer be put back. */
  onGone: (task: string) => void;
  ref: RefObject<HTMLElement | null>;
}

const STANDINGS = ['waits', 'works', 'rests'] as const;
/** Of the row of a project's own folder, for the key that leaves its terminal. */
export const folderRowKey = (project: string): string => `folder:${project}`;

const sessionRow = (session: ListRow): WorkRow => ({ kind: 'session', key: session.key, session });

/** The projects with their tasks, who waits first in each; the agents started elsewhere. */
export function WorkList({ monitor, list, chosen, standsOf, cameOf, isNewShown, projects, openFolder, branchOf, onOpenFolder, onChooseFolder, continuesThere, state, spellOf, nameOf, projectNameOf, agentNameOf, changesOf, notice, onNew, onChoose, onContinue, onPutBack, onGone, ref }: WorkListProps) {
  const t = useTranslations('workStatus.startWork');
  const { nowMs } = monitor;
  const elsewhereId = useId();
  const pane = useRef<HTMLDivElement>(null);
  const held = useHandHold(pane);
  const [keys] = useFrozen(list.rows.map((row) => row.key), held);
  // Under the hand a row says its new state at once, but none moves, leaves or grows: only those that stood in full stay so.
  const [inFull] = useFrozen(list.rows.filter((row) => waitsForPerson(row.session)).map((row) => row.key), held);
  const sessions = [...list.elsewhere, ...list.rows.flatMap((row) => (row.kind === 'session' ? [row.session] : []))];
  // By number, which an agent keeps: a place that followed its state would move at every step.
  const elsewhere = sessions
    .filter((session) => (held ? !keys.includes(session.key) : !waitsForPerson(session)))
    .toSorted((a, b) => a.number - b.number);
  const isInAtlas = ({ agent }: ListRow) => agent.tool === 'atlas' || agent.terminal === 'atlas';
  const [inAtlas, outside] = [elsewhere.filter(isInAtlas), elsewhere.filter((session) => !isInAtlas(session))];
  const below = new Set(elsewhere.map(({ key }) => key));
  const grouping = listGrouping.use();
  const showsResting = listShowsResting.use();
  const showsOutside = listShowsOutside.use();
  const folded = foldedProjects.use();
  const standingOf = (row: WorkRow): 'waits' | 'works' | 'rests' => {
    const heard = standsOf(row)?.is;
    if (heard ? heard === 'waits' : waitsForPerson(row.session)) return 'waits';
    const isMaking = row.kind === 'task' && row.task.phase.is === 'making';
    return isMaking || spellOf(row).doing === 'starts' || (heard ?? row.session?.agent.state) === (heard ? 'works' : 'working') ? 'works' : 'rests';
  };
  // What the person has not looked at yet is no row at rest, and neither is the one that is open.
  const isPutAway = (row: WorkRow) => !showsResting && row.key !== chosen && state.takenOffAtMs[row.key] === undefined && cameOf(row)?.isUnread !== true && standingOf(row) === 'rests';
  const all = inHeldOrder([...list.rows.filter((row) => row.kind === 'task'), ...sessions.filter(({ key }) => !below.has(key)).map(sessionRow)], held ? keys : list.rows.map(({ key }) => key));
  const rows = showsResting ? all : all.filter((row) => !isPutAway(row));
  const groups = projectGroupsOf(rows, projects, monitor.root, projectNameOf);
  useRowGlide(pane, [...rows, ...inAtlas, ...outside].map(({ key }) => `${key}:${inFull.includes(key)}`).join());
  const [card, setCard] = useState<{ task: string; beside: DOMRect } | null>(null);
  const cardRow = card && list.rows.find(({ key }) => key === card.task && state.takenOffAtMs[key] === undefined);
  const item = (row: WorkRow) => (
    <WorkRowItem
      key={row.key}
      row={row}
      name={nameOf(row)}
      chosen={row.key === chosen}
      isAskedInFull={waitsForPerson(row.session) && row.key !== chosen && inFull.includes(row.key)}
      held={held}
      project={grouping === 'state' && groups.length > 1 && row.kind === 'task' ? projectNameOf(row.task.repository) : null}
      agentName={agentNameOf(row)}
      isStopping={state.stopping.has(row.key)}
      stayedListed={state.refusal?.task === row.key && state.refusal.why.is === 'lineStays'}
      endedAtMs={state.endedAtMs[row.key] ?? null}
      spell={spellOf(row)}
      stands={standsOf(row)}
      came={cameOf(row)}
      changes={row.kind === 'task' ? changesOf(row.task) : null}
      continuesThere={row.key === continuesThere}
      nowMs={nowMs}
      sessionsReadAtMs={monitor.sessionsReadAtMs}
      onChoose={() => onChoose(row)}
      onContinue={() => onContinue(row.key)}
      onCard={row.kind === 'task' && row.task.phase.is === 'ready' ? (element) => setCard({ task: row.key, beside: element.getBoundingClientRect() }) : undefined}
    />
  );
  const rowOf = (row: WorkRow) => state.takenOffAtMs[row.key] === undefined ? item(row) : (
    <TakenOffRow key={row.key} atMs={state.takenOffAtMs[row.key]!} isFolderThere={row.kind === 'task' && lostPlaceOf(row.task) === null} onPutBack={() => onPutBack(row.key)} onGone={() => onGone(row.key)} />
  );
  const folderRow = ({ path, isOpen }: ProjectGroup, name: string) => isOpen ? (
    <li key={`folder:${path}`} className={rowClass(openFolder === path)}>
      <button type="button" data-testid="work-project-row" data-row-button={folderRowKey(path)} aria-current={openFolder === path || undefined} title={path} onClick={() => onOpenFolder(path)} className={cn('grid min-h-10 grid-cols-[0.875rem_minmax(0,1fr)] content-center items-center gap-x-2.5 py-1.75', rowPressClass)}>
        <SquareTerminal size={ICON_SIZE.md} aria-hidden className="text-[color:var(--color-text-tertiary)]" />
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 truncate text-body leading-body text-[color:var(--color-text-secondary)]">{name}</span>
          {/* Beside the name: a line of its own would move every row below once the branch is known. */}
          {branchOf(path) === null ? null : <span className="ml-auto min-w-0 shrink-2 truncate font-terminal text-code leading-label text-[color:var(--color-text-tertiary)]">{branchOf(path)}</span>}
        </span>
      </button>
    </li>
  ) : null;
  return (
    <nav ref={ref} aria-label={t('screen')} data-testid="work-list" className="flex w-70 flex-none flex-col pt-3">
      <div className={cn('mx-2 mb-1.5 flex-none rounded-card transition-colors', RAISED_CLASS, isNewShown ? 'bg-[color:var(--color-overlay-3)]' : 'hover:bg-[color:var(--color-overlay-3)]')}>
        <button
          type="button"
          data-testid="work-new"
          data-new-worktree
          aria-current={isNewShown || undefined}
          aria-keyshortcuts={isApplePlatform() ? 'Meta+N' : 'Control+Shift+N'}
          data-row-button={NEW_TASK}
          onClick={() => onNew()}
          className={cn('flex h-10 items-center gap-2.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', rowPressClass)}
        >
          <Plus size={14} aria-hidden className={isNewShown ? undefined : 'text-[color:var(--color-text-tertiary)]'} />
          {t('new')}
          <span aria-hidden className="ml-auto text-label leading-label font-normal text-[color:var(--color-text-tertiary)]">{newWorktreeKeyWords()}</span>
        </button>
      </div>
      <ListHead onChooseFolder={onChooseFolder} />
      <div ref={pane} data-testid="work-rows" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2 pt-1 [scrollbar-width:none]">
        {grouping === 'project' ? groups.map((group) => {
          const isFolded = folded.includes(group.path);
          return (
            <section key={group.path} aria-label={group.name} data-testid="work-project-group" className="pb-2">
              <ProjectHead group={group} isFolded={isFolded} waiting={group.rows.filter((row) => standingOf(row) === 'waits').length} onFold={() => foldedProjects.toggle(group.path)} onNew={() => onNew(group.path)} />
              {isFolded ? null : <ul className="grid gap-0.5">{folderRow(group, t('list.folder'))}{group.rows.map(rowOf)}</ul>}
            </section>
          );
        }) : (
          <>
            <ul className="grid gap-0.5 pb-2">{groups.map((group) => folderRow(group, group.name))}</ul>
            {STANDINGS.map((standing) => {
              const standingRows = rows.filter((row) => standingOf(row) === standing);
              return standingRows.length === 0 ? null : (
                <section key={standing} aria-label={t(`list.${standing}`)} className="pb-2">
                  <h3 className="flex h-8 items-center px-5 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(`list.${standing}`)}</h3>
                  <ul className="grid gap-0.5">{standingRows.map(rowOf)}</ul>
                </section>
              );
            })}
          </>
        )}
        {/* Atlas's own chats stand in no terminal at all, and an agent in a tab in none outside. */}
        {inAtlas.length > 0 ? <ul className="mt-0.5 grid gap-0.5">{inAtlas.map((session) => item(sessionRow(session)))}</ul> : null}
        {showsOutside && outside.length > 0 ? (
          <section aria-labelledby={elsewhereId}>
            <h3 id={elsewhereId} className="flex items-center gap-1.5 px-5 pb-2 pt-5 text-label leading-label text-[color:var(--color-text-secondary)]"><AppWindow aria-hidden size={ICON_SIZE.sm} className="flex-none text-[color:var(--outside-light)]" /><span className="truncate">{t('elsewhere')}</span></h3>
            <ul data-testid="work-elsewhere" className="grid gap-0.5">{outside.map((session) => item(sessionRow(session)))}</ul>
          </section>
        ) : null}
      </div>
      {notice}
      {cardRow?.kind === 'task' && card ? (
        <WorktreeCard
          key={card.task}
          task={cardRow.task}
          name={nameOf(cardRow)}
          beside={card.beside}
          // Its row calls one that is open, with nothing known of its work, no more than running.
          state={cardRow.session && !isOnlyRunning(cardRow.session.agent) ? cardRow.session.agent.state : null}
          stands={standsOf(cardRow)}
          endedAtMs={cameOf(cardRow)?.ageOfMs ?? state.endedAtMs[card.task] ?? null}
          isStopping={state.stopping.has(card.task)}
          nowMs={nowMs}
          onSeeFiles={() => {
            setCard(null);
            onChoose(cardRow);
          }}
          onClose={() => setCard(null)}
        />
      ) : null}
    </nav>
  );
}
