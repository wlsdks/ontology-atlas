import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useConceptTitles } from '@/entities/vault-session';
import { standsIn } from '@/features/projects-folder';
import { talkBoxes } from '@/features/talk-box';
import { useSavedRules, versionToAskAbout } from '@/shared/lib/started-work/saved-rules';
import { useMeanwhileOf, useWhileClosedPage } from '@/shared/lib/started-work/while-closed';
import { useIsComputerPanelOpen } from '@/shared/lib/work-status/bar-panels';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { useTellTheBar } from '@/shared/lib/work-status/work-in-the-bar';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { PageHeaderBar } from '@/shared/ui';
import { Area } from '@/shared/ui/surfaces/area';
import type { Monitor, SessionListLine } from '@/widgets/work-monitor';
import { agentTerminalOf, ComputerPanel, hasEnded, listRowsOf, runsAgent, runsElsewhere, useLowDisk, waitsForPerson, type WorkRow } from '@/widgets/work-monitor';

import { isSaidMeanwhile } from '../../model/talk/row-standing';
import { isLeft, leftBy, leftInRow, type LeftTree } from '../../model/work/left-to-do';
import type { LineNote } from '../../model/work/line-notes';
import { NEW_TASK } from '../../model/work/start-boxes';
import { nextToRead, readingOf } from '../../model/work/open-file';
import { useTaskProjects } from '../../model/work/task-projects';
import { canGoOn } from '../../model/work/task-terminals';
import { MonitorSpeech } from '../bar/MonitorSpeech';
import { boardAgentOf, hasWorktree } from './board/board-agent';
import { BoardStage } from './board/BoardStage';
import { useRowWords } from './came/use-came-words';
import { headOf, isCalm, withoutReport } from './came/what-came';
import { checksBeside, rowChecksOf } from './came/checks-seen';
import { SeenChecksCard } from './came/SeenChecksCard';
import { ReadInTalk } from './came/ReadInTalk';
import { WhatCameBlock } from './came/WhatCameBlock';
import { projectDesk, workDesk } from './desk';
import { ElsewhereChanged } from './elsewhere/ElsewhereChanged';
import { useOpenFile } from './file/use-open-file';
import { useResultMarks } from './head/ResultMarks';
import { LIST_BUTTON_X, WorkHead } from './head/WorkHead';
import { useTypingFocus } from './keyboard/use-typing-focus';
import { useEscapeFromOpen, useNewTaskKey, usePlaceKey, useResultKey } from './keyboard/use-work-keys';
import { MergedStep } from './left/MergedStep';
import { NextStep } from './left/NextStep';
import { ReadFirstStep } from './left/ReadFirstStep';
import { NotesStep } from './left/NotesStep';
import { useNotesSend } from './left/use-notes-send';
import { useLeftOfTasks } from './left/use-left-of-tasks';
import { useAgentNames } from './list/use-agent-names';
import { useHeardBeginnings, useRowStandings, useStandings } from './list/use-row-standings';
import { useWorkRows } from './list/use-work-rows';
import { LostLines } from './LostLines';
import { MiddleStage } from './middle/MiddleStage';
import { useMiddle } from './middle/use-middle';
import { NewProjectDialog } from './new-project/NewProjectDialog';
import { useKeepLastTask } from './open/last-task';
import { useOpening } from './open/use-opening';
import { type TaskRow, useSeenInView, useWhatIsOpen } from './open/use-what-is-open';
import { useListWidth } from './panels/list-width';
import { usePanels } from './panels/use-panels';
import { usePassing } from './pass/use-passing';
import { isRemovable } from './removal/RemoveQuestion';
import { KeepRulesAsk } from './result/KeepRulesAsk';
import { ResultPane } from './result/ResultPane';
import { TaskSubagents } from './result/TaskSubagents';
import { usePanelOrder } from './result/use-panel-order';
import { glyphOf, isAtRest } from './row-line';
import { useNewTaskPage } from './start/use-new-task-page';
import { TaskInTalkContext } from './talk/task-in-talk';
import { showTerminalOf, useTaskInTalk } from './talk/use-agent-talk';
import { useTerminalTab } from './terminals/ProjectTabs';
import { useProjectInFront } from './terminals/use-project-in-front';
import { isTidiedAway, lostPlaceOf, offersTakeOff, usePlaceWords } from './use-place-words';
import { useTaskChanges } from './use-task-changes';
import { useTreesWords } from './use-trees-words';
import { AskedMeanwhile } from './while-closed/AskedMeanwhile';
import { WhileClosedStage } from './while-closed/WhileClosedStage';
import { WorkList } from './WorkList';

/** Of the open tabs and their panels. */
const TABS = 'work';

/** The chosen folder cannot be read, or none is chosen. A task that was started keeps its row and its terminals. */
export const refreshTasks = async (): Promise<void> => void (await workDesk.refresh());

export interface UnusableFolder {
  /** Why no new task can start in it. */
  says: string;
  /** The whole screen while no task is listed, and before the tasks are known. */
  withoutTasks: ReactNode;
  unknown: ReactNode;
  /** Atlas may read this computer for the folder, though no task can start in it. */
  isGranted: boolean;
  /** A terminal opens in it all the same. */
  opensTerminal: boolean;
}

/** Work: the tasks started here, the chosen one's agent, and what came of it, with a panel on either side that folds. The worktrees open in the task's place, so the list is never left. */
export default function WorkScreen({ monitor, home = null, notice, conflicts = 0, readsLine, onChooseFolder, unusable, isWhereArrived, ticketsOf = null, isInGit = false }: { /** The folder whose tickets the screen Tickets shows. */ ticketsOf?: string | null; /** Whether Git shows the repository whose worktrees these are. */ isInGit?: boolean; monitor: Monitor; /** The repository of the open folder, where another one's work is on show. */ home?: string | null; notice: ReactNode; /** Worktrees that change the same lines. */ conflicts?: number; /** What is said of the reads of sessions, beside their switches; none where no repository is read. */ readsLine?: SessionListLine; onChooseFolder: () => void; unusable?: UnusableFolder; /** The repository on show is the one to look in for what was pressed in the menu bar. */ isWhereArrived: boolean }) {
  const t = useTranslations('workStatus.startWork');
  const placeWords = usePlaceWords();
  const state = useSyncExternalStore(workDesk.subscribe, workDesk.read, workDesk.read);
  const nameButton = useRef<HTMLButtonElement>(null);
  const { nowMs, reading, go } = monitor;

  const { work, root, spellOf, nameOf, renamed } = useWorkRows(monitor, state);
  const projects = useTaskProjects(monitor.root, home);
  const projectNameOf = (path: string) => projects?.nameOf(path) ?? folderName(path);
  const open = useWhatIsOpen({ monitor, state, work });
  const { place, elsewhere, row, task, chosen } = open;
  const isBoard = place === 'worktrees';
  const whileClosed = useWhileClosedPage();
  const isUsable = unusable === undefined;
  const front = useProjectInFront({ monitor, state, work, root, projects, open, isUsable, opensTerminalStill: unusable?.opensTerminal === true });
  const terminalTab = useTerminalTab();
  useSeenInView(open, monitor);
  const opening = useOpening({ monitor, state, rows: work.rows, root, projects, open, front, isWhereArrived, onTerminal: (terminal) => file.chose(terminal) });

  const isComputerOpen = useIsComputerPanelOpen();
  const freeGb = useLowDisk(monitor.root, monitor.visible && isUsable && !isComputerOpen);
  const treesSay = useTreesWords(monitor);
  useTellTheBar(isUsable && !reading ? monitor.worktrees.length : null, treesSay, freeGb);

  useKeepLastTask(task);
  const agentStandings = useStandings(work.rows);
  const changesOf = useTaskChanges(monitor, work.rows, task?.repository ?? (front.isStartShown ? front.project : root), agentStandings);
  const titles = useConceptTitles();
  const titleOf = (note: string) => titles.get(note) || note;
  const taskName = (id: string) => {
    const named = work.rows.find(({ key }) => key === id);
    return named ? nameOf(named) : null;
  };
  // Only in a worktree of the repository is it known what it left, and only something left gets a panel.
  const leftThere = elsewhere === null ? [] : leftBy(elsewhere, monitor);
  const changesThere = leftThere.some(isLeft);
  // An agent that still writes in the same worktree would have its half-written files committed.
  const othersRestIn = ({ id }: LeftTree, key: string | null, taskId: string | null = null) =>
    [...listRowsOf(monitor.board, monitor.sessions), ...listRowsOf(monitor.inTasks.board, monitor.inTasks.sessions)].every((other) => other.key === key || other.endedAtMs !== null || !other.agent.worktreeIds.some((worktree) => worktree === id || worktree === taskId) || isAtRest(other));
  const restsThere = (tree: LeftTree) => isAtRest(elsewhere) && othersRestIn(tree, elsewhere?.key ?? null);
  const panels = usePanels(task !== null || (changesThere && 'both'));
  const { room, open: stands, press: fold, listRef, resultRef } = panels;
  const listWidth = useListWidth(room);
  const page = useRef<HTMLElement>(null);
  useEscapeFromOpen(open, go, listRef);
  // Asked for on one session: another one opened later is not scrolled to its commits.
  const [commitsAskedOf, setCommitsAskedOf] = useState({ key: '', times: 0 });
  const commitsAsked = commitsAskedOf.key === elsewhere?.key ? commitsAskedOf.times : 0;
  const hasResultBeside = task !== null || (changesThere && room === 'both');
  const changes = task && changesOf(task);
  const agentsElsewhere = new Map(work.rows.flatMap((one) => (one.kind === 'task' && one.session && runsElsewhere(one.task, one.session) ? [[one.task.id, one.session.agent.state] as const] : [])));
  const leftOf = useLeftOfTasks({ tasks: work.rows.flatMap((one) => (one.kind === 'task' ? [one.task] : [])), open: task, changes, standings: agentStandings, elsewhere: agentsElsewhere, listedAtMs: monitor.sessionsReadAtMs }, monitor, changesOf);
  const left = task && leftOf(task);
  const arranged = usePanelOrder(task?.id ?? null, changes);
  const paths = (arranged?.parts ?? []).flatMap(({ files }) => files.map(({ path }) => path));
  // Of an agent whose list was not read just now nothing is known, so it is not known to rest.
  const agent = row && !reading && monitor.sessionList === 'read' ? (row.session?.agent ?? null) : null;
  const middle = useMiddle({ monitor, state, open, front, agent });
  const { agentId, isCovered, isInTalk, record } = middle;
  const standings = useRowStandings({ monitor, state, rows: work.rows, standings: agentStandings, spellOf, changesOf, open: { task: task?.id ?? null, says: middle.heardStanding } });
  const { standsOf, cameOf } = standings;
  const cameHere = row && cameOf(row);
  const taskInTalk = useTaskInTalk();
  // The conversation says it where it was said, and the panel and its head only where no conversation stands.
  const isSaidInTalk = task !== null && taskInTalk === task.id;
  const unread = cameHere?.isUnread && !isCalm(cameHere.says) ? cameHere.says : null;
  const unreadWords = useRowWords(isSaidInTalk ? withoutReport(unread) : unread, nowMs);
  useHeardBeginnings(middle.heardHere);
  usePlaceKey(middle);
  const openFile = useOpenFile({ task, agent, desk: workDesk, enterAtMs: state.enterAtMs[agentId ?? ''], list: changes, paths, panelRef: resultRef, nameRef: nameButton, isInTalk });
  const standsHere = row && standsOf(row);
  const isAtWork = standsHere ? standsHere.is === 'works' || standsHere.is === 'waits' : agent?.state === 'working' || waitsForPerson(row?.session ?? null);
  // A file stands over the agent's terminal: another tab hides it, and its press brings that one forward.
  const isAsked = agentStandings[agentId ?? '']?.stands === 'asks';
  const notes = useNotesSend({ task, paths, isAtWork, isAsked, isElsewhere: task !== null && runsElsewhere(task, row?.session ?? null), onContinue: async (words) => (task ? workDesk.continueTask(task.id, words) : null), onSent: openFile.notesSent, nowMs });
  const inSight = middle.isCovered ? { openPath: null, lastPath: openFile.openPath ?? openFile.lastPath } : {};
  const file = { ...openFile, ...inSight, press: (path: string, from: HTMLElement | null = null) => {
    if (task) workDesk.showTerminal(task.id, null);
    record.close();
    openFile.press(path, from);
  }, pressNote: (note: Pick<LineNote, 'id' | 'path'>) => {
    if (task) workDesk.showTerminal(task.id, null);
    record.close();
    openFile.pressNote(note);
  }, view: openFile.view && { ...openFile.view, onSendNotes: notes.send } };
  const focus = useTypingFocus({ open, front, middle, file, paths, listRef, nameRef: nameButton });
  useResultKey(focus, { isOff: task === null || isAsked, isInFile: file.view?.hasKeyboard === true });

  const lost = task && lostPlaceOf(task);
  const takesOffBelow = task !== null && lost !== null && offersTakeOff(placeWords(task, lost));

  const end = task && standings.ends.get(task.id);
  // An agent that left and runs again is not away: what it said stands with its age, and an end with no words is over.
  const isBack = task !== null && task.terminals.some(runsAgent);
  const hasCame = end && !(isBack && end.came.told.kind === 'nothing' && headOf(end.came).is === 'left');
  const isMeanwhile = end !== null && end !== undefined && isSaidMeanwhile(Date.parse(end.came.at), agent?.allSubagents ?? []);
  const agentStands = agentStandings[agentId ?? '']?.stands;
  const endToSay = hasCame && !isMeanwhile ? end : null;
  const sayingOfEnd = { isBack, isWorking: agentStands === 'works', nowMs, files: { listed: paths, openPath: file.openPath, press: file.press }, titleOf };
  const readInTalk = isSaidInTalk && endToSay ? <ReadInTalk key={endToSay.came.id} isInSight={endToSay.came.settled === 'not' && file.openPath === null} onRead={() => void standings.settle(endToSay.task, endToSay.came.id, 'read')} /> : null;
  const came = endToSay && !isSaidInTalk ? <WhatCameBlock end={endToSay} {...sayingOfEnd} onSettle={(id, as) => void standings.settle(endToSay.task, id, as)} /> : null;
  const checksSeen = end?.checks ?? null;
  const checksInTalk = useMemo(() => {
    const beside = checksBeside(checksSeen, changes);
    return checksSeen && { runs: checksSeen.runs, rows: beside?.rows ?? [] };
  }, [checksSeen, changes]);

  const isElsewhere = task !== null && runsElsewhere(task, row?.session ?? null);
  const canAsk = task !== null && !isAtWork && !isAsked && !isElsewhere && !task.holdsMessage && lost === null && (task.canContinue || (agentTerminalOf(task) !== null && !hasEnded(task)));
  const checks = end?.checks ? <SeenChecksCard key={`checks-${end.task}`} checks={end.checks} changes={changes} isWorking={agentStands === 'works'} nowMs={nowMs} asks={canAsk ? { task, turn: (end.came.lastEnded ?? end.came).at, onContinue: (words) => workDesk.continueTask(task.id, words) } : null} /> : null;

  const turnEndedAt = agentStandings[agentId ?? '']?.turnEndedAt ?? null;
  // With no changed file listed there is nothing to read first.
  const readingOfTask = arranged === null ? 'read' : readingOf({ isOpen: file.openPath !== null, openedAtMs: openFile.openedAtMs, turnEndedAtMs: turnEndedAt === null ? null : Date.parse(turnEndedAt) });
  const restsHere = (tree: LeftTree) => row !== null && isAtRest(row.session, { of: row.task, spell: spellOf(row), stands: standsHere }) && othersRestIn(tree, row.session?.key ?? null, row.task.id);
  // Words in the box are what the person does next.
  const hasDraft = useSyncExternalStore(talkBoxes.subscribe, () => task !== null && talkBoxes.read(task.id).draft.trim() !== '');
  const stepForm = stands.result ? 'card' : 'row';
  const isMerged = left?.trees[0]?.isMerged === true;
  const nextOfTask = task && left && isMerged && stepForm === 'card' && isRemovable(task) && left.trees.every(restsHere) ? <MergedStep key={`merged-${task.id}`} task={task} base={left.base} /> : task && left && !isTidiedAway(task) ? <NextStep key={`next-${task.id}`} form={stepForm} task={task} tree={left.trees[0] ?? null} base={left.base} isAtRest={left.trees.every(restsHere)} isAsked={isAsked} isElsewhere={runsElsewhere(task, row?.session ?? null)} onContinue={(words) => workDesk.continueTask(task.id, words)} isNext={readingOfTask === 'read' && !(stepForm === 'row' && hasDraft)} nowMs={nowMs} /> : null;
  // What failed, or ran before the last edit, is settled before the work is committed.
  const areChecksNext = rowChecksOf(end?.checks ?? null, changes, true) !== null;
  // With the pane folded, the changes and what failed would otherwise be passed over for the commit.
  const filesInOrder = arranged?.parts.flatMap(({ files }) => files.map(({ path }) => path)) ?? [];
  const firstToRead = nextToRead(filesInOrder, file.lastPath);
  const mustRead = task !== null && !stands.result && readingOfTask === 'unread' && !isAtWork && !isAsked && changes?.kind === 'read' && changes.landed !== 'whole' && firstToRead !== null;
  const readFirst = mustRead ? <ReadFirstStep key={`read-${task.id}`} files={changes.files.length} checks={rowChecksOf(end?.checks ?? null, changes, true)} isNext={!hasDraft} onSee={() => file.press(firstToRead)} /> : null;
  // Words that wait for a press come before what Git still needs.
  const leftOfTask = task && (notes.notes.length > 0 || notes.sentCount !== null) ? <NotesStep key={`notes-${task.id}`} program={task.program} form={stepForm} notes={notes} isAtWork={isAtWork} isAsked={isAsked} /> : (readFirst ?? nextOfTask);
  const isSaidBelow = readFirst !== null && leftOfTask === readFirst && cameHere?.says?.is === 'checks';
  const marks = useResultMarks(isSaidBelow ? null : unreadWords, changes, taskName);
  const subagents = task && agentId ? (
    <TaskSubagents
      key={agentId}
      agentTalk={middle.agentTalk}
      now={middle.subagentsNow}
      isAtWork={isAtWork}
      open={isCovered ? undefined : record.subagent}
      nowMs={nowMs}
      onOpen={(subagent) => {
        workDesk.showTerminal(task.id, null);
        if (subagent !== null) return record.show(agentId, subagent);
        record.close();
        if (record.subagent === null && !isInTalk) workDesk.terminal(agentId).focus();
      }}
    />
  ) : null;

  // An answer was seen to end on it: a version that began nothing was not tried.
  const tried = task?.rules && hasCame && headOf(end.came).is === 'finished' ? task : null;
  const askedVersion = versionToAskAbout(useSavedRules(tried?.repository ?? null, tried?.id), tried);
  const keepRules = tried?.model && askedVersion !== null ? <KeepRulesAsk key={tried.id} project={tried.repository} model={tried.model} version={askedVersion} /> : null;

  const seesChangesOf = useRef<string | null>(null);
  const showWantedChanges = useEffectEvent(() => {
    if (task === null || seesChangesOf.current === null) return;
    const isWanted = seesChangesOf.current === task.id;
    const path = firstToRead ?? filesInOrder[0];
    if (isWanted && path === undefined) return;
    seesChangesOf.current = null;
    if (isWanted && path !== undefined) file.press(path);
  });
  useEffect(() => showWantedChanges(), [task?.id, arranged]);

  const did = useMeanwhileOf(task?.id ?? null);
  const stillAsks = did !== null && row !== null && did.did.did.kind === 'asks' && standings.waits(row) ? did.did.did : null;
  const askedMeanwhile = did && stillAsks && !isInTalk && !isCovered ? <AskedMeanwhile askedAtMs={stillAsks.askedAt === null ? null : Date.parse(stillAsks.askedAt)} closedAtMs={Date.parse(did.closedAt)} nowMs={nowMs} /> : null;

  const isUnusable = unusable !== undefined && !unusable.opensTerminal && !projects && !state.tasks?.length;
  useNewTaskKey(isUnusable, opening.startNew);
  const pickerTitle = useTranslations('codeFolder')('pickerTitle');
  const chooseProject = async () => {
    const picked = await pickTauriSourceDirectory(pickerTitle);
    if (picked !== null) opening.addProject(picked);
  };
  // A folder that cannot be used makes way for the one chosen; one that can stays beside it.
  const newTask = useNewTaskPage({ monitor, state, work, root, projects, unusable: unusable?.says, onChooseFolder: unusable ? onChooseFolder : () => void chooseProject(), opening, standings, spellOf, nameOf, titleOf, changesOf, leftOf });
  const { accounts, agentNameOf } = useAgentNames(isUsable ? root : null);
  const passing = usePassing({
    from: row,
    rows: work.rows,
    project: task ? projectNameOf(task.repository) : '',
    accounts,
    standings: agentStandings,
    asks: standings.waits,
    glyphOf: (one) => glyphOf(one.task, one.session, spellOf(one), standsOf(one)),
    nameOf,
    agentNameOf,
    open: (one, terminal) => {
      opening.openTask(one);
      workDesk.showTerminal(one.key, null);
      workDesk.terminal(terminal).focus();
    },
  });

  const computer = <ComputerPanel monitor={renamed} readsLine={readsLine} onChooseFolder={unusable && !unusable.isGranted ? onChooseFolder : undefined} />;
  if (isUnusable) return <>{state.tasks === null ? unusable.unknown : unusable.withoutTasks}{computer}</>;
  const head = (
    <WorkHead
      monitor={monitor}
      state={state}
      root={root}
      projects={projects}
      open={open}
      front={front}
      opening={opening}
      standings={standings}
      middle={middle}
      panels={panels}
      rows={work.rows}
      nameOf={nameOf}
      projectNameOf={projectNameOf}
      idPrefix={TABS}
      hasBoard={isUsable}
      readsLine={readsLine}
      ticketsOf={ticketsOf}
      isInGit={isInGit}
      hasResult={hasResultBeside}
      marks={task !== null && !stands.result ? marks : null}
      takesOffBelow={takesOffBelow}
      onFocusTab={focus.focusTab}
      nameRef={nameButton}
    />
  );
  const meanwhile = place === 'while-closed' ? (
    <Area left={stands.list ? 'pane' : 'sheet'} right="sheet" className="flex-1">
      {whileClosed && open.isKnown ? (
        <WhileClosedStage
          of={whileClosed}
          rows={work.rows.filter((one) => one.kind === 'task' && state.takenOffAtMs[one.key] === undefined) as TaskRow[]}
          standings={standings}
          nameOf={nameOf}
          changesOf={(one) => changesOf(one.task)}
          nowMs={nowMs}
          onOpen={(one, act) => {
            seesChangesOf.current = act === 'see' ? one.key : null;
            const terminal = agentTerminalOf(one.task);
            if (act === 'answer' && terminal) showTerminalOf(terminal.id);
            if (act !== 'open') workDesk.showTerminal(one.key, null);
            opening.openRow(one);
          }}
        />
      ) : null}
    </Area>
  ) : null;
  const board = isBoard ? (
    <BoardStage
      monitor={renamed}
      agents={[...work.rows, ...[...work.elsewhere, ...work.inside].map((session): WorkRow => ({ kind: 'session', key: session.key, session }))]
        .filter((one) => hasWorktree(one) && state.takenOffAtMs[one.key] === undefined)
        .map((one) => boardAgentOf(one, { nameOf, spellOf, standsOf, asks: standings.asks, changes: one.kind === 'task' ? changesOf(one.task) : null, left: one.kind === 'task' ? leftInRow(leftOf(one.task)) : null }))}
      conflicts={conflicts}
      notice={notice}
      changesOf={(one) => (one.kind === 'task' ? changesOf(one.task) : null)}
      checksOf={(one) => standings.ends.get(one.key)?.checks ?? null}
      projectOf={(one) => (one.kind === 'task' && !standsIn(one.task.repository, root) ? projectNameOf(one.task.repository) : null)}
      onEnter={opening.openRow}
      onGoOn={(branch) => {
        opening.startNew(root);
        workDesk.editBox(NEW_TASK, { goesOnWith: `refs/heads/${branch}`, preview: null });
      }}
      onNew={() => opening.startNew()}
    />
  ) : null;
  return (
    <main id="main" ref={page} style={{ '--work-list-w': `${listWidth.width}px` } as CSSProperties} onFocus={focus.onFocus} onBlur={focus.onBlur} onKeyDownCapture={file.stopHeldKey} data-work-status-surface data-work-screen aria-busy={!open.isKnown} className="topology-ui-scale flex h-full min-h-0 flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]">
      <PageHeaderBar title={t('screen')} columns={{ from: listWidth.width + LIST_BUTTON_X - 8, content: head }} />
      <div className="flex min-h-0 flex-1">
        {stands.list && !isBoard ? (
          <WorkList
            ref={listRef}
            monitor={monitor}
            list={work}
            inTabs={front.inTabs}
            placeOf={front.placeOf}
            chosen={chosen ?? front.agentInTab}
            isNewShown={front.isStartShown}
            width={listWidth}
            // Straight to the page while the hand moves: the screen is worked out anew once it lets go.
            onWidth={(width) => page.current?.style.setProperty('--work-list-w', `${listWidth.held(width)}px`)}
            projects={projects?.open ?? (front.opensTerminal ? [{ path: root, name: projectNameOf(root) }] : [])}
            openFolder={front.isLarge ? front.project : null}
            branchOf={(path) => projectDesk.of(path).start?.branch}
            onOpenFolder={opening.openProject}
            onAddProject={opening.addProject}
            continuesThere={task && canGoOn(task) ? task.id : null}
            state={state}
            spellOf={spellOf}
            standsOf={standsOf}
            cameOf={cameOf}
            restOf={standings.restOf}
            isRead={open.isKnown}
            areEndsTold={standings.areEndsTold}
            agentNameOf={agentNameOf}
            tellsAccounts={accounts.length > 1}
            leftOf={(one) => leftInRow(leftOf(one))}
            changesOf={changesOf}
            nameOf={nameOf}
            projectNameOf={projectNameOf}
            notice={<><LostLines lost={state.lost} isKeptOn={state.isLostKeptOn} onClear={() => void workDesk.clearLost()} />{notice}</>}
            onNew={opening.startNew}
            onChoose={opening.openRow}
            onContinue={(id) => {
              const pressed = work.rows.find(({ key }) => key === id);
              if (pressed?.kind === 'task') opening.openTask(pressed);
              void workDesk.continueTask(id);
            }}
            onPutBack={(id) => void workDesk.putBack(id)}
            onDrawn={workDesk.sawRows}
          />
        ) : null}
        {board ?? meanwhile ?? <div className="flex min-w-0 flex-1">
          {readInTalk}
          <Area left={stands.list ? 'pane' : 'sheet'} right={stands.result && hasResultBeside ? 'pane' : 'sheet'} className="flex-1">
            <TaskInTalkContext value={{ checks: checksInTalk, end: endToSay, ...sayingOfEnd }}><MiddleStage
              monitor={monitor}
              renamed={renamed}
              state={state}
              open={open}
              front={front}
              opening={opening}
              standings={standings}
              middle={middle}
              focus={focus}
              file={file}
              newTask={newTask}
              askedMeanwhile={askedMeanwhile}
              passing={passing}
              terminalTab={terminalTab}
              nameOf={nameOf}
              projectNameOf={projectNameOf}
              isUnheard={(one) => spellOf(one).doing === 'unheard'}
              idPrefix={TABS}
              nextStep={stands.result ? null : leftOfTask}
              changedElsewhere={{
                hasPanel: changesThere,
                over: elsewhere && changesThere && room !== 'both' ? <ElsewhereChanged monitor={monitor} session={elsewhere} trees={leftThere} isAtRest={restsThere} form="over" commitsAsked={commitsAsked} /> : null,
                onSeeCommits: () => {
                  if (room === 'both' && !stands.result) fold('result');
                  setCommitsAskedOf({ key: elsewhere?.key ?? '', times: commitsAsked + 1 });
                },
              }}
              onChooseFolder={onChooseFolder}
            /></TaskInTalkContext>
          </Area>
          {elsewhere && hasResultBeside && stands.result ? <ElsewhereChanged key={`changed-${elsewhere.key}`} ref={resultRef} monitor={monitor} session={elsewhere} trees={leftThere} isAtRest={restsThere} form="beside" commitsAsked={commitsAsked} /> : null}
          {task && stands.result ? <ResultPane key={`result-${task.id}`} ref={resultRef} task={task} notes={notes.notes} isSeeNext={readingOfTask === 'unread' && !isAtWork && notes.notes.length === 0} subagents={subagents} isAtWork={isAtWork || (agent?.allSubagents.length ?? 0) > 0} left={areChecksNext ? <>{checks}{leftOfTask}</> : leftOfTask} came={<>{areChecksNext ? null : checks}{came}{keepRules}</>} mergedInto={isMerged ? left.base : null} isTidied={isTidiedAway(task)} read={changes} arranged={arranged} file={file} taskName={taskName} titleOf={titleOf} nowMs={nowMs} /> : null}
        </div>}
      </div>
      <p role="status" data-testid="work-file-closed" className="sr-only">{file.closed === null ? null : t('file.closed', { name: file.closed })}</p>
      <MonitorSpeech monitor={monitor} />
      <NewProjectDialog onMade={opening.addProject} />
      {computer}
    </main>
  );
}
