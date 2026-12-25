import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { PageHeaderBar } from '@/shared/ui';

import type { Monitor } from '../../model/monitor-view';
import { agentTerminalOf, NEW_TASK, shownTerminalOf, stageContinues } from '../../model/work/work-desk';
import { MonitorSpeech } from '../bar/MonitorSpeech';
import { listRowsOf, type ListRow } from '../sessions/list-layout';
import { workDesk } from './desk';
import { LostLines } from './LostLines';
import { ElsewhereStage } from './ElsewhereStage';
import type { TaskSpell } from './TaskState';
import { TaskBox } from './TaskBox';
import { TaskStage } from './TaskStage';
import { WorkList } from './WorkList';
import { agentDoingOf, inHeldOrder, runsElsewhere, waitsForPerson, workRowsOf, type WorkRow } from './work-rows';

/** The branch's own words, for a task nobody named. */
const branchWords = (branch: string) => (branch.split('/').at(-1) ?? branch).replaceAll('-', ' ');

/** The chosen folder cannot be read, or none is chosen. A task that was started keeps its row and its terminals. */
export interface UnusableFolder {
  /** Why no new task can start in it. */
  says: string;
  /** The whole screen while no task is listed, and before the tasks are known. */
  withoutTasks: ReactNode;
  unknown: ReactNode;
}

/** Work: the tasks started here at the left, and the chosen one's terminals. */
export default function WorkScreen({ monitor, notice, chooseRepository, onChooseFolder, unusable }: { monitor: Monitor; notice: ReactNode; chooseRepository: ReactNode; onChooseFolder: () => void; unusable?: UnusableFolder }) {
  const t = useTranslations('workStatus.startWork');
  const desk = workDesk;
  const state = useSyncExternalStore(desk.subscribe, desk.read, desk.read);
  const list = useRef<HTMLElement>(null);
  const { nowMs, reading, selected, go } = monitor;

  // Monitor's own clock: it stops while the page is hidden and moves at once when it is back.
  useEffect(() => void desk.refresh(), [desk, nowMs]);

  useEffect(() => void desk.readLost(), [desk]);

  const read = workRowsOf(state.tasks ?? [], monitor, state.endedAtMs);
  // Until Monitor has read who waits, the list stands as it was left, so no row moves as a hand reaches for it.
  const lastLook = reading ? desk.lastLook() : null;
  const work = lastLook ? { ...read, rows: inHeldOrder(read.rows, lastLook.order) } : read;
  const root = lastLook?.root ?? monitor.root;
  useEffect(() => {
    if (!reading && state.tasks !== null) desk.keepLook({ order: work.rows.map(({ key }) => key), root: monitor.root });
  });
  const hueOf = (row: WorkRow) => row.session?.hue ?? (row.kind === 'task' ? desk.hueOf(row.key) : null);
  useEffect(() => {
    for (const row of work.rows) if (row.kind === 'task' && row.session) desk.keepHue(row.key, row.session.hue);
  });
  const doing = new Map(work.rows.flatMap((row) => (row.kind === 'task' ? [[row.key, agentDoingOf(row, state.begun, monitor.sessionList)] as const] : [])));
  // Only a look of Monitor's tells it anything new: `nowMs` is its clock.
  const looked = useLatestRef(doing);
  useEffect(() => {
    if (!reading) desk.sawAgents(looked.current);
    void desk.tidyTabs();
  }, [desk, looked, reading, nowMs]);
  useEffect(() => {
    // Only an answer names a model.
    for (const row of work.rows) if (row.kind === 'task' && row.session?.agent.model != null) desk.sawAnswer(agentTerminalOf(row.task)?.id ?? '');
  });
  const spellOf = (row: WorkRow): TaskSpell => {
    const { key } = row;
    const does = doing.get(key) ?? 'rests';
    const isReopened = row.kind === 'task' && state.reopened.has(agentTerminalOf(row.task)?.id ?? '');
    return { isReopened, doing: does, sinceMs: (does === 'starts' ? state.startingSinceMs : state.workingSinceMs)[key] ?? null };
  };
  const repositoryOf = (row: WorkRow) => (row.kind === 'task' && row.task.repository !== root ? folderName(row.task.repository) : null);
  const nameOf = (row: WorkRow) => (row.kind === 'session' ? row.session.name : row.task.name || row.task.title || row.session?.name || branchWords(row.task.branch));

  // What opens first is settled once, when both the tasks and who waits are known; from then on only a press opens.
  const isKnown = state.tasks !== null && !reading;
  const isShown = state.isPlaced || isKnown;
  useEffect(() => () => void desk.leave(), [desk]);
  const selectedTask = work.rows.find((row) => row.kind === 'task' && row.session !== null && row.session.key === selected?.key)?.key ?? null;
  const longestWait = work.rows.find((row) => row.kind === 'task' && waitsForPerson(row.session))?.key ?? null;
  const newest = work.rows.find((row) => row.kind === 'task')?.key ?? NEW_TASK;
  // The first drawing shows it already: a row drawn for another one would slide away under the hand.
  const opensFirst = selectedTask ?? longestWait ?? state.open ?? newest;
  const [presses, setPresses] = useState(0);
  // A choice made on another screen is followed once: a session Monitor later finds in another folder moves no view.
  const followed = useRef<string | null>(null);
  const selectedKey = selected?.key ?? null;
  useLayoutEffect(() => {
    if (selectedKey === null) followed.current = null;
    else if (selectedTask && followed.current !== selectedKey) {
      followed.current = selectedKey;
      desk.openTask(selectedTask);
    }
    if (!state.isPlaced && isKnown) desk.openTask(opensFirst);
  }, [desk, state.isPlaced, isKnown, selectedKey, selectedTask, opensFirst]);

  const elsewhere = selected && !selectedTask ? (listRowsOf(monitor.board, monitor.sessions).find(({ key }) => key === selected.key) ?? null) : null;
  const openTask = state.isPlaced ? state.open : isKnown ? opensFirst : null;
  const shown = elsewhere ? null : (work.rows.find((row) => row.kind === 'task' && row.key === openTask) ?? null);
  const chosen = elsewhere?.key ?? shown?.key ?? null;

  // What ended in the terminal the person is looking at is seen. Asked again on Monitor's clock, for the window that comes back to the front.
  const isAgentInFront = shown?.kind === 'task' && shownTerminalOf(shown.task, state.shown)?.id === agentTerminalOf(shown.task)?.id;
  const inView = isAgentInFront ? shown.session : null;
  const unseenKey = inView?.agent.state === 'finished' ? inView.agent.seenKey : null;
  const { onSeen } = monitor.actions;
  useEffect(() => {
    if (unseenKey && document.hasFocus()) onSeen(unseenKey);
  }, [unseenKey, onSeen, nowMs]);

  // Whoever typed in a terminal, went to another screen and came back types on in it.
  const shownTerminal = shown?.kind === 'task' ? (shownTerminalOf(shown.task, state.shown)?.id ?? null) : null;
  const hasArrived = useRef(false);
  useEffect(() => {
    if (!isShown || hasArrived.current) return;
    hasArrived.current = true;
    if (shownTerminal !== null && desk.focused() === shownTerminal) desk.terminal(shownTerminal).focus();
  }, [desk, isShown, shownTerminal]);
  const onFocus = ({ target }: FocusEvent<HTMLElement>) => {
    // The page's own focus on arrival stands on a heading, which nobody types in.
    if (target.tabIndex >= 0) desk.keepFocus(target.closest<HTMLElement>('[data-terminal]')?.dataset.terminal ?? null);
  };

  const select = (session: ListRow | null) => {
    if ((session?.key ?? null) !== (selected?.key ?? null)) go.select(session?.key ?? null);
  };
  const open = (row: Extract<WorkRow, { kind: 'task' }>, terminal: string | null) => {
    followed.current = row.session?.key ?? null;
    desk.openTask(row.key);
    // Only Monitor's own sessions have a place in the address.
    select(monitor.sessions.some(({ key }) => key === row.session?.key) ? row.session : null);
    if (terminal === null) return;
    desk.showTerminal(row.key, terminal);
    desk.terminal(terminal).focus();
  };

  if (unusable && !state.tasks?.length) return state.tasks === null ? unusable.unknown : unusable.withoutTasks;
  return (
    <main id="main" onFocus={onFocus} data-work-status-surface data-work-screen aria-busy={!isKnown} className="topology-ui-scale flex h-full min-h-0 flex-col bg-[color:var(--color-elevated)] text-[color:var(--color-text-primary)]">
      <PageHeaderBar frame="panes" title={t('screen')} meta={chooseRepository} />
      <div className="flex min-h-0 flex-1">
      <WorkList
        ref={list}
        monitor={monitor}
        list={work}
        isUsable={unusable === undefined}
        chosen={chosen}
        isNewShown={isShown && chosen === null}
        inFront={isAgentInFront && shown.session?.agent.ask?.kind === 'outside' ? shown.key : null}
        continuesThere={shown?.kind === 'task' && stageContinues(shown.task, state.shown) ? shown.key : null}
        state={state}
        spellOf={spellOf}
        repositoryOf={repositoryOf}
        nameOf={nameOf}
        hueOf={hueOf}
        notice={<><LostLines lost={state.lost} isKeptOn={state.isLostKeptOn} onClear={() => void desk.clearLost()} />{notice}</>}
        onNew={() => {
          setPresses(presses + 1);
          desk.openTask(NEW_TASK);
          select(null);
        }}
        onChoose={(row) => (row.kind === 'task' ? open(row, shownTerminalOf(row.task, state.shown)?.id ?? null) : select(row.session))}
        onContinue={(task) => {
          desk.openTask(task);
          void desk.continueTask(task);
        }}
        onPutBack={(task) => void desk.putBack(task)}
        onGone={(task) => void desk.forget(task)}
        onAnswerThere={(row) => open(row, agentTerminalOf(row.task)?.id ?? null)}
        onElsewhere={select}
      />
      {elsewhere ? (
        <ElsewhereStage key={elsewhere.key} monitor={monitor} session={elsewhere} />
      ) : shown?.kind === 'task' ? (
        <TaskStage
          key={shown.key}
          task={shown.task}
          name={nameOf(shown)}
          hue={hueOf(shown)}
          desk={desk}
          state={state}
          isListed={shown.session?.agent.isListed === true}
          hasAnswered={state.answeredBack.has(agentTerminalOf(shown.task)?.id ?? '')}
          isElsewhere={runsElsewhere(shown.task, shown.session)}
          nowMs={nowMs}
          onChooseFolder={onChooseFolder}
          onLeave={() => list.current?.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(shown.key)}"]`)?.focus()}
        />
      ) : isShown ? (
        // With no task the box has the typing focus on arrival, as from a press; the first press on New then counts as another.
        <section aria-label={t('new')} data-testid="work-new-task" className="flex min-w-0 flex-1 flex-col items-center justify-center bg-[color:var(--color-canvas)] px-5">
          <TaskBox boxKey={NEW_TASK} repositoryPath={monitor.root} unusable={unusable?.says} word={t('start')} presses={presses > 0 ? presses + 1 : Number(work.rows.length === 0)} desk={desk} state={state} nowMs={nowMs} />
        </section>
      ) : null}
      </div>
      <MonitorSpeech monitor={monitor} />
    </main>
  );
}
