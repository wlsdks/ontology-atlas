import { useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { Monitor, MonitorActions } from '../../model/monitor-view';
import { agentTerminalOf, type DeskState } from '../../model/work/work-desk';
import { SessionTile } from '../SessionTile';
import type { ListRow } from '../sessions/list-layout';
import { StateWord } from '../sessions/StateWord';
import { useFrozen } from '../sessions/use-frozen';
import { useRowGlide } from '../sessions/use-row-glide';
import { ComputerLine } from './ComputerLine';
import { useHandHold } from './use-hand-hold';
import { FOCUS_CLASS, FOOT_CLASS } from './work-classes';
import { TakenOffRow } from './TakenOffRow';
import { lostPlaceOf } from './use-place-words';
import type { TaskSpell } from './TaskState';
import { inHeldOrder, waitsForPerson, type WorkRow, type WorkRows } from './work-rows';
import { WorkRowItem } from './WorkRowItem';

export interface WorkListProps {
  monitor: Monitor;
  list: WorkRows;
  /** The row whose content is shown beside the list; `null` while the box is. */
  chosen: string | null;
  isNewShown: boolean;
  /** The task whose agent's terminal is in front. */
  inFront: string | null;
  /** The task whose stage offers Continue itself. */
  continuesThere: string | null;
  state: Pick<DeskState, 'endedAtMs' | 'refusal' | 'stopping' | 'takenOffAtMs'>;
  spellOf: (row: WorkRow) => TaskSpell;
  repositoryOf: (row: WorkRow) => string | null;
  nameOf: (row: WorkRow) => string;
  hueOf: (row: WorkRow) => ListRow['hue'];
  /** Whether the chosen folder can be read; the computer's figures come with its reads, and so does the tab they open. */
  isUsable?: boolean;
  /** What the screen says of its own reads, at the list's foot. */
  notice: ReactNode;
  onNew: () => void;
  onChoose: (row: WorkRow) => void;
  onContinue: (task: string) => void;
  onPutBack: (task: string) => void;
  /** A task taken off the list can no longer be put back. */
  onGone: (task: string) => void;
  onAnswerThere: (row: Extract<WorkRow, { kind: 'task' }>) => void;
  onElsewhere: (session: ListRow) => void;
  ref: Ref<HTMLElement>;
}

/** The tasks, who waits first; then the agents started elsewhere, folded, and this computer. */
export function WorkList({ monitor, list, chosen, isNewShown, inFront, continuesThere, state, spellOf, repositoryOf, nameOf, hueOf, isUsable = true, notice, onNew, onChoose, onContinue, onPutBack, onGone, onAnswerThere, onElsewhere, ref }: WorkListProps) {
  const t = useTranslations('workStatus.startWork');
  const { nowMs, activity } = monitor;
  const pane = useRef<HTMLDivElement>(null);
  const held = useHandHold(pane, monitor.actions.hold);
  const [keys] = useFrozen(list.rows.map((row) => row.key), held);
  // A card closes only once the hand is out of the list, or what lies under it would move up to the pointer.
  const [frontKey] = useFrozen(inFront, held);
  const rows = inHeldOrder(list.rows, keys);
  const firstWait = rows.find((row) => waitsForPerson(row.session))?.key ?? null;
  useRowGlide(pane, rows.map((row) => `${row.key}:${waitsForPerson(row.session)}`).join());
  // A request that arrives here never takes the typing focus: the person may be typing in a terminal.
  const actions = useMemo<MonitorActions>(() => ({ ...monitor.actions, claimFocus: () => false }), [monitor.actions]);
  return (
    <nav ref={ref} aria-label={t('screen')} data-testid="work-list" className="flex w-62 flex-none flex-col bg-[color:var(--color-frame)]">
      <div className="flex h-11 flex-none items-center px-2">
        <button
          type="button"
          data-testid="work-new"
          aria-current={isNewShown || undefined}
          onClick={onNew}
          className={cn(
            'flex h-8 items-center gap-2 rounded-card px-3 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] transition-colors hover:bg-[color:var(--color-overlay-2)]',
            isNewShown && 'bg-[color:var(--color-overlay-3)]',
            FOCUS_CLASS,
          )}
        >
          <Plus size={ICON_SIZE.lg} aria-hidden />
          {t('new')}
        </button>
      </div>
      <div ref={pane} data-testid="work-rows" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain pt-1.5 [scrollbar-width:none]">
        <ul>
          {rows.map((row) => state.takenOffAtMs[row.key] !== undefined ? (
            <TakenOffRow key={row.key} atMs={state.takenOffAtMs[row.key]!} isFolderThere={row.kind === 'task' && lostPlaceOf(row.task) === null} onPutBack={() => onPutBack(row.key)} onGone={() => onGone(row.key)} />
          ) : (
            <WorkRowItem
              key={row.key}
              row={row}
              name={nameOf(row)}
              hue={hueOf(row)}
              chosen={row.key === chosen}
              first={row.key === firstWait}
              isInFront={row.key === frontKey}
              repository={repositoryOf(row)}
              isStopping={state.stopping.has(row.key)}
              stayedListed={state.refusal?.task === row.key && state.refusal.why.is === 'lineStays'}
              endedAtMs={state.endedAtMs[row.key] ?? null}
              spell={spellOf(row)}
              continuesThere={row.key === continuesThere}
              activity={activity.get(row.session?.agent.worktreeId ?? '') ?? null}
              nowMs={nowMs}
              actions={actions}
              onChoose={() => onChoose(row)}
              onContinue={() => onContinue(row.key)}
              onAnswerThere={row.kind === 'task' && isAskedHere(row) ? () => onAnswerThere(row) : undefined}
            />
          ))}
        </ul>
      </div>
      <div className="flex-none px-2 pb-2.5 pt-2">
        {notice}
        {list.elsewhere.length > 0 ? <Elsewhere sessions={list.elsewhere} chosen={chosen} nowMs={nowMs} onChoose={onElsewhere} /> : null}
        {isUsable ? <ComputerLine monitor={monitor} /> : null}
      </div>
    </nav>
  );
}

/** Whether the agent asks in a terminal Atlas holds: one that runs in the person's own terminal program is named by Monitor. */
const isAskedHere = ({ task, session }: Extract<WorkRow, { kind: 'task' }>): boolean =>
  session?.agent.ask?.kind === 'outside' && session.agent.ask.terminal === null && agentTerminalOf(task) !== null;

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
                className={cn('block w-full rounded-card px-3 py-1.5 text-left transition-colors hover:bg-[color:var(--color-overlay-2)]', session.key === chosen && 'bg-[color:var(--color-elevated)]', FOCUS_CLASS)}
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
