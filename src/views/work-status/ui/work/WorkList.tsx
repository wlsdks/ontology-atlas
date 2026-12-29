import { Fragment, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AppWindow, Plus, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { newWorktreeKeyWords } from '@/shared/lib/keyboard/new-worktree-key';

import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { RowStanding } from '../../model/talk/row-standing';
import type { TaskChangesRead } from '../../model/work/changes-reader';
import type { Monitor } from '../../model/monitor-view';
import { NEW_TASK, type DeskState } from '../../model/work/work-desk';
import { isOnlyRunning, type ListRow } from '../sessions/list-layout';
import { useFrozen } from '../sessions/use-frozen';
import type { RowCame } from './came/what-came';
import { TakenOffRow } from './TakenOffRow';
import { lostPlaceOf } from './use-place-words';
import type { TaskSpell } from './TaskState';
import { useHandHold } from './use-hand-hold';
import { rowsByProject } from './rows-by-project';
import { RAISED_CLASS, rowClass, rowPressClass } from './work-classes';
import { inHeldOrder, waitsForPerson, type WorkRow, type WorkRows } from './work-rows';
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
  /** The project's own folder, whose terminals stand beside no task; `null` where none can open there. */
  project: { name: string; isOpen: boolean; onOpen: () => void } | null;
  /** The task whose stage offers Continue itself. */
  continuesThere: string | null;
  state: Pick<DeskState, 'endedAtMs' | 'refusal' | 'stopping' | 'takenOffAtMs'>;
  spellOf: (row: WorkRow) => TaskSpell;
  repositoryOf: (row: WorkRow) => string | null;
  nameOf: (row: WorkRow) => string;
  /** What a project is called, where several are open: each then stands over its own rows. */
  projectNameOf?: ((repository: string) => string) | null;
  changesOf: (task: StartedTask) => TaskChangesRead | null;
  /** What the screen says of its own reads, at the list's foot. */
  notice: ReactNode;
  onNew: () => void;
  onChoose: (row: WorkRow) => void;
  onContinue: (task: string) => void;
  onPutBack: (task: string) => void;
  /** A task taken off the list can no longer be put back. */
  onGone: (task: string) => void;
  ref: RefObject<HTMLElement | null>;
}

const sessionRow = (session: ListRow): WorkRow => ({ kind: 'session', key: session.key, session });

/** The tasks, who waits first; the agents started elsewhere. */
export function WorkList({ monitor, list, chosen, standsOf, cameOf, isNewShown, project, continuesThere, state, spellOf, repositoryOf, nameOf, projectNameOf = null, changesOf, notice, onNew, onChoose, onContinue, onPutBack, onGone, ref }: WorkListProps) {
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
  const [inAtlas, outside] = [elsewhere.filter(({ agent }) => agent.tool === 'atlas'), elsewhere.filter(({ agent }) => agent.tool !== 'atlas')];
  const below = new Set(elsewhere.map(({ key }) => key));
  const rows = inHeldOrder([...list.rows.filter((row) => row.kind === 'task'), ...sessions.filter(({ key }) => !below.has(key)).map(sessionRow)], held ? keys : list.rows.map(({ key }) => key));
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
      repository={projectNameOf ? null : repositoryOf(row)}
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
  return (
    <nav ref={ref} aria-label={t('screen')} data-testid="work-list" className="flex w-70 flex-none flex-col pt-3">
      <div className={cn('mx-2 mb-1.5 flex-none rounded-card transition-colors', RAISED_CLASS, isNewShown ? 'bg-[color:var(--color-overlay-3)]' : 'hover:bg-[color:var(--color-overlay-3)]')}>
        <button
          type="button"
          data-testid="work-new"
          data-new-worktree
          aria-current={isNewShown || undefined}
          aria-keyshortcuts={isApplePlatform() ? 'Meta+N' : 'Control+Shift+N'}
          onClick={onNew}
          className={cn('flex h-10 items-center gap-2.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', rowPressClass)}
        >
          <Plus size={14} aria-hidden className={isNewShown ? undefined : 'text-[color:var(--color-text-tertiary)]'} />
          {t('new')}
          <span aria-hidden className="ml-auto text-label leading-label font-normal text-[color:var(--color-text-tertiary)]">{newWorktreeKeyWords()}</span>
        </button>
      </div>
      {project ? (
        <div className={cn('flex-none', rowClass(project.isOpen))}>
          <button type="button" data-testid="work-project-row" data-row-button={NEW_TASK} aria-current={project.isOpen || undefined} title={project.name} onClick={project.onOpen} className={cn('flex h-9 items-center gap-2.5 text-body leading-body text-[color:var(--color-text-primary)]', rowPressClass)}>
            <SquareTerminal size={14} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
            <span className="truncate">{project.name}</span>
          </button>
        </div>
      ) : null}
      <div ref={pane} data-testid="work-rows" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2 pt-1 [scrollbar-width:none]">
        {(projectNameOf ? rowsByProject(rows, monitor.root) : [{ repository: '', rows }]).map((project, index) => (
          <Fragment key={project.repository}>
            {projectNameOf ? (
              <h3 data-testid="work-project-name" title={project.repository} className={cn('truncate px-5 pb-1.5 pt-3 text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', index > 0 && 'mt-2 border-t border-[color:var(--color-divider)]')}>{projectNameOf(project.repository)}</h3>
            ) : null}
            <ul aria-label={projectNameOf ? projectNameOf(project.repository) : undefined} className="grid gap-0.5">
              {project.rows.map((row) => state.takenOffAtMs[row.key] !== undefined ? (
                <TakenOffRow key={row.key} atMs={state.takenOffAtMs[row.key]!} isFolderThere={row.kind === 'task' && lostPlaceOf(row.task) === null} onPutBack={() => onPutBack(row.key)} onGone={() => onGone(row.key)} />
              ) : item(row))}
            </ul>
          </Fragment>
        ))}
        {/* Atlas's own chats stand in no terminal at all. */}
        {inAtlas.length > 0 ? <ul className="mt-0.5 grid gap-0.5">{inAtlas.map((session) => item(sessionRow(session)))}</ul> : null}
        {outside.length > 0 ? (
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
