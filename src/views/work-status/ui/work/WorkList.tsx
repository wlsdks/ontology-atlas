import { Fragment, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { RowStanding } from '../../model/talk/row-standing';
import type { TaskChangesRead } from '../../model/work/changes-reader';
import type { Monitor } from '../../model/monitor-view';
import type { DeskState } from '../../model/work/work-desk';
import { SessionTile } from '../SessionTile';
import type { ListRow } from '../sessions/list-layout';
import { StateWord } from '../sessions/StateWord';
import { useFrozen } from '../sessions/use-frozen';
import { useRowGlide } from '../sessions/use-row-glide';
import type { RowCame } from './came/what-came';
import { ComputerLine } from './ComputerLine';
import { TakenOffRow } from './TakenOffRow';
import { lostPlaceOf } from './use-place-words';
import type { TaskSpell } from './TaskState';
import { useHandHold } from './use-hand-hold';
import { rowsByProject } from './rows-by-project';
import { FOCUS_CLASS, FOOT_CLASS } from './work-classes';
import { inHeldOrder, waitsForPerson, type WorkRow, type WorkRows } from './work-rows';
import { WorkRowItem } from './WorkRowItem';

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
  /** The task whose stage offers Continue itself. */
  continuesThere: string | null;
  state: Pick<DeskState, 'endedAtMs' | 'refusal' | 'stopping' | 'takenOffAtMs'>;
  spellOf: (row: WorkRow) => TaskSpell;
  repositoryOf: (row: WorkRow) => string | null;
  nameOf: (row: WorkRow) => string;
  /** What a project is called, where several are open: each then stands over its own rows. */
  projectNameOf?: ((repository: string) => string) | null;
  changesOf: (task: StartedTask) => TaskChangesRead | null;
  /** Whether the chosen folder can be read; the computer's figures come with its reads, and so does the tab they open. */
  isUsable?: boolean;
  /** What the screen says of its own reads, at the list's foot. */
  notice: ReactNode;
  /** That the disk runs short, over the line of the computer it is about. */
  diskShort?: ReactNode;
  /** Reads another folder; none where the open folder decides it. */
  chooseRepository: ReactNode;
  onNew: () => void;
  onChoose: (row: WorkRow) => void;
  onContinue: (task: string) => void;
  onPutBack: (task: string) => void;
  /** A task taken off the list can no longer be put back. */
  onGone: (task: string) => void;
  onElsewhere: (session: ListRow) => void;
  ref: RefObject<HTMLElement | null>;
}

/** The tasks, who waits first; then the agents started elsewhere, folded, and this computer. */
export function WorkList({ monitor, list, chosen, standsOf, cameOf, isNewShown, continuesThere, state, spellOf, repositoryOf, nameOf, projectNameOf = null, changesOf, isUsable = true, notice, diskShort, chooseRepository, onNew, onChoose, onContinue, onPutBack, onGone, onElsewhere, ref }: WorkListProps) {
  const t = useTranslations('workStatus.startWork');
  const { nowMs } = monitor;
  const pane = useRef<HTMLDivElement>(null);
  const held = useHandHold(pane);
  const [keys] = useFrozen(list.rows.map((row) => row.key), held);
  // Under the hand a row says its new state at once, but none moves, leaves or grows: only those that stood in full stay so.
  const [inFull] = useFrozen(list.rows.filter((row) => waitsForPerson(row.session)).map((row) => row.key), held);
  const answered = held ? list.elsewhere.filter(({ key }) => keys.includes(key)) : [];
  const rows = inHeldOrder([...list.rows, ...answered.map((session): WorkRow => ({ kind: 'session', key: session.key, session }))], keys);
  const elsewhere = list.elsewhere.filter((session) => !answered.includes(session));
  useRowGlide(pane, rows.map((row) => `${row.key}:${inFull.includes(row.key)}`).join());
  return (
    <nav ref={ref} aria-label={t('screen')} data-testid="work-list" className="flex w-62 flex-none flex-col border-r border-[color:var(--color-divider)] bg-[color:var(--color-elevated)]">
      <button
        type="button"
        data-testid="work-new"
        aria-current={isNewShown || undefined}
        onClick={onNew}
        className={cn(
          'flex h-10 w-full flex-none items-center gap-2.25 px-4 text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)]',
          isNewShown && 'bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]',
          FOCUS_CLASS,
        )}
      >
        <Plus size={ICON_SIZE.md} aria-hidden />
        {t('new')}
      </button>
      <div ref={pane} data-testid="work-rows" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none]">
        {(projectNameOf ? rowsByProject(rows, monitor.root) : [{ repository: '', rows }]).map((project, index) => (
          <Fragment key={project.repository}>
            {projectNameOf ? (
              <h3 data-testid="work-project-name" title={project.repository} className={cn('truncate px-4 pb-1 pt-3 text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', index > 0 && 'mt-2 border-t border-[color:var(--color-divider)]')}>{projectNameOf(project.repository)}</h3>
            ) : null}
            <ul aria-label={projectNameOf ? projectNameOf(project.repository) : undefined}>
              {project.rows.map((row) => state.takenOffAtMs[row.key] !== undefined ? (
                <TakenOffRow key={row.key} atMs={state.takenOffAtMs[row.key]!} isFolderThere={row.kind === 'task' && lostPlaceOf(row.task) === null} onPutBack={() => onPutBack(row.key)} onGone={() => onGone(row.key)} />
              ) : (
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
                />
              ))}
            </ul>
          </Fragment>
        ))}
      </div>
      <div className="flex-none pb-2 pt-1.5">
        {notice}
        {chooseRepository}
        {elsewhere.length > 0 ? <Elsewhere sessions={elsewhere} chosen={chosen} nowMs={nowMs} onChoose={onElsewhere} /> : null}
        {diskShort}
        {isUsable ? <ComputerLine monitor={monitor} /> : null}
      </div>
    </nav>
  );
}

/** Agents the person started in their own terminals, folded to a count until it is pressed. */
function Elsewhere({ sessions, chosen, nowMs, onChoose }: { sessions: readonly ListRow[]; chosen: string | null; nowMs: number; onChoose: (session: ListRow) => void }) {
  const t = useTranslations('workStatus.startWork');
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" data-testid="work-elsewhere" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className={FOOT_CLASS}>
        <span>{t('elsewhere')}</span>
        <span>{sessions.length}</span>
      </button>
      {isOpen ? (
        <ul data-testid="work-elsewhere-list" className="max-h-60 overflow-y-auto overscroll-contain pb-1">
          {sessions.map((session) => (
            <li key={session.key}>
              <button
                type="button"
                data-row-button={session.key}
                aria-current={session.key === chosen || undefined}
                title={session.name}
                onClick={() => onChoose(session)}
                className={cn('block w-full px-4 py-1.25 text-left transition-colors hover:bg-[color:var(--color-overlay-2)]', session.key === chosen && 'bg-[color:var(--color-overlay-3)]', FOCUS_CLASS)}
              >
                <span className="flex items-center gap-2">
                  <SessionTile number={session.number} hue={session.hue} />
                  <span className="min-w-0 flex-1 truncate text-body leading-body text-[color:var(--color-text-primary)]">{session.name}</span>
                </span>
                <span className="mt-0.5 flex pl-6.5"><StateWord row={session} nowMs={nowMs} /></span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
