import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FocusEvent, type ReactNode } from 'react';
import { Minimize2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useGitLook } from '@/shared/lib/open-vault/git-look';
import { cn } from '@/shared/lib/cn';
import { useOpenFolderManifest } from '@/entities/vault-session';
import { standsIn } from '@/features/projects-folder';
import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { useClaimShellKey } from '@/shared/lib/keyboard/shell-key-claims';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { arrivingSession } from '@/shared/lib/navigation/session-arrival';
import { useIsComputerPanelOpen } from '@/shared/lib/work-status/bar-panels';
import { terminalAccount } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { useSavedRules, versionToAskAbout } from '@/shared/lib/started-work/saved-rules';
import { newWorktreeWindow } from '@/shared/lib/work-status/new-worktree-window';
import { useTellTheBar } from '@/shared/lib/work-status/work-in-the-bar';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { IconButton, PageHeaderBar } from '@/shared/ui';
import { Area } from '@/shared/ui/surfaces/area';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { Monitor, SessionListLine } from '@/widgets/work-monitor';
import { agentDoingOf, agentTerminalOf, ComputerPanel, inHeldOrder, type ListRow, listRowsOf, rowNameOf, runsAgent, runsElsewhere, seenDoing, taskNamesOf, useLowDisk, useOpenArrivingTask, waitsForPerson, withNames, type WorkRow, workRowsOf, WorkStatusReads } from '@/widgets/work-monitor';
import { answeredAgentsOf } from '../../model/work/answered-agents';
import { boxOf, canGoOn, NEW_TASK, shownPlainOf, stageTerminalOf } from '../../model/work/work-desk';
import { isLeft, leftBy, leftInRow, type LeftTree } from '../../model/work/left-to-do';
import { asksSinceDone, isSaidMeanwhile, rowStandingApart, withThoseAtWork, type RowStanding } from '../../model/talk/row-standing';
import { addedProjects, isSameProject } from '../../model/work/added-projects';
import { useTaskProjects } from '../../model/work/task-projects';
import { MonitorSpeech } from '../bar/MonitorSpeech';
import { projectDesk, startedPrograms, workDesk } from './desk';
import { useRowWords } from './came/use-came-words';
import { WhatCameBlock } from './came/WhatCameBlock';
import { KeepRulesAsk } from './result/KeepRulesAsk';
import { boardAgentOf, hasWorktree } from './board/board-agent';
import { BoardStage } from './board/BoardStage';
import { BackTab, BoardTab } from './board/BoardTab';
import { BoardCleanup } from './board/CleanupButton';
import { ElsewhereChanged } from './elsewhere/ElsewhereChanged';
import { ElsewhereStage } from './elsewhere/ElsewhereStage';
import { OpenFile } from './file/OpenFile';
import { useOpenFile } from './file/use-open-file';
import { keepLastTask, lastTaskOf, readLastTask } from './last-task';
import { NextStep, sawStandings } from './left/NextStep';
import { NextStepRow } from './left/next-step-row';
import { useLeftOfTasks } from './left/use-left-of-tasks';
import { hiddenProjects } from './list/list-view';
import { LostLines } from './LostLines';
import { useResultMarks } from './head/ResultMarks';
import { SizeOffer } from './head/SizeOffer';
import { TaskBranch } from './head/TaskBranch';
import { TaskTicket } from './head/TaskTicket';
import { WaitingMark } from './head/WaitingMark';
import { NewProjectDialog } from './new-project/NewProjectDialog';
import { PanelButton } from './panels/PanelButton';
import { DeskForm, type DeskFormProps } from './new-worktree/DeskForm';
import { NewWorktreeStage } from './new-worktree/NewWorktreeStage';
import type { WorktreeForm } from './new-worktree/use-worktree-form';
import { useAskingTasks } from './new-worktree/use-asking-tasks';
import { useStartAccounts } from './new-worktree/use-start-accounts';
import { useListWidth } from './panels/list-width';
import { usePanels } from './panels/use-panels';
import { PassingContext } from './pass/passing';
import { usePassing } from './pass/use-passing';
import { ResultPane } from './result/ResultPane';
import { TaskSubagents } from './result/TaskSubagents';
import { usePanelOrder } from './result/use-panel-order';
import type { TaskSpell } from './TaskState';
import { SubagentStage } from './talk/SubagentStage';
import { TalkSwitch } from './talk/TalkSwitch';
import { useAgentTalk, useRowStanding, useTaskInTalk } from './talk/use-agent-talk';
import { TaskStage } from './TaskStage';
import { RecentWork, type RecentTask } from './start/RecentWork';
import { useTicketToStart } from './start/use-ticket-to-start';
import { PlaceMeeting } from './start-place';
import { ProjectStage } from './terminals/ProjectStage';
import { ProjectTabs, useTerminalTab } from './terminals/ProjectTabs';
import { TaskTabs } from './terminals/TaskTabs';
import { useStartables } from './terminals/use-startables';
import { useWebTabs } from './terminals/use-web-tabs';
import { WebStage } from './terminals/WebStage';
import { isFolderAway, isTidiedAway, lostPlaceOf, offersTakeOff, usePlaceWords } from './use-place-words';
import { cameInRow, glyphOf, isAtRest } from './row-line';
import { headOf, isCalm } from './came/what-came';
import type { TalkPlace } from '../../model/talk/talk-place';
import type { SubagentsNow } from '../../model/work/subagents';
import { useTaskAddress } from '../../model/work/use-task-address';
import { useTaskChanges } from './use-task-changes';
import { useTaskEnds } from './use-task-ends';
import { useTreesWords } from './use-trees-words';
import { NAME_CLASS } from './work-classes';
import { folderRowKey } from './list/ProjectHead';
import { ofProject, ofTask, webTabs } from './web-desk';
import { restOfRow } from './list/rests/rest-of-row';
import { useTasksThatRun } from './list/rests/use-tasks-that-run';
import { WorkList } from './WorkList';
import { pageAsks } from './answer/page-asks';

/** From the conversation to its terminal and back; with Control alone the letter belongs to the program. */
const placeKey = () => (isApplePlatform() ? { key: 'j', meta: true, withoutShift: true, withoutControl: true, alt: false } : { key: 'j', meta: true, shift: true, alt: false });

/** From the page's left edge: the list's button over the list's right end, then the tabs, 8 past the list. */
/** From the list's right edge: its button, and what stands over the middle. */
const LIST_BUTTON_X = -36;
const HEAD_X = 8;
/** What is in it wraps to a line nobody sees once less than its own least width is left, so no name is cut to one letter. */
const GONE_UNDER_ITS_LEAST_WIDTH = "flex h-7 flex-wrap overflow-hidden before:h-full before:w-0 before:content-['']";

/** Of the open tabs and their panels. */
const TABS = 'work';

/** The chosen folder cannot be read, or none is chosen. A task that was started keeps its row and its terminals. */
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
export default function WorkScreen({ monitor, notice, conflicts = 0, readsLine, onChooseFolder, unusable, isWhereArrived, ticketsOf = null, isInGit = false }: { /** The folder whose tickets the screen Tickets shows. */ ticketsOf?: string | null; /** Whether Git shows the repository whose worktrees these are. */ isInGit?: boolean; monitor: Monitor; notice: ReactNode; /** Worktrees that change the same lines. */ conflicts?: number; /** What is said of the reads of sessions, beside their switches; none where no repository is read. */ readsLine?: SessionListLine; onChooseFolder: () => void; unusable?: UnusableFolder; /** The repository on show is the one to look in for what was pressed in the menu bar. */ isWhereArrived: boolean }) {
  const t = useTranslations('workStatus.startWork');
  const tool = useTranslations('workStatus.tool');
  const placeWords = usePlaceWords();
  const desk = workDesk;
  const state = useSyncExternalStore(desk.subscribe, desk.read, desk.read);
  const nameButton = useRef<HTMLButtonElement>(null);
  const { nowMs, reading, selected, go, address } = monitor;
  // What is open from the list's foot, in the place of a task.
  const place = address.tab === 'sessions' ? null : address.tab;

  // Monitor's own clock: it stops while the page is hidden and moves at once when it is back.
  useEffect(() => void desk.refresh(), [desk, nowMs]);
  useEffect(() => void desk.readLost(), [desk]);

  const read = workRowsOf(state.tasks ?? [], monitor, state.endedAtMs, (id) => projectDesk.projectWith(id) !== null);
  // Until Monitor has read who waits, the list stands as it was left, so no row moves as a hand reaches for it.
  const lastLook = reading ? desk.lastLook() : null;
  const work = lastLook ? { ...read, rows: inHeldOrder(read.rows, lastLook.order) } : read;
  const root = lastLook?.root ?? monitor.root;
  useEffect(() => {
    if (!reading && state.tasks !== null) desk.keepLook({ order: work.rows.map(({ key }) => key), root: monitor.root });
  });
  const doing = new Map(work.rows.flatMap((row) => (row.kind === 'task' ? [[row.key, agentDoingOf(row, state.begun, monitor.sessionList)] as const] : [])));
  // Only a look of Monitor's tells it anything new: `nowMs` is its clock.
  const looked = useLatestRef(doing);
  useEffect(() => {
    if (!reading) desk.sawAgents(looked.current);
    void desk.tidyTabs();
  }, [desk, looked, reading, nowMs]);
  const spellOf = (row: WorkRow): TaskSpell => {
    const { key } = row;
    const does = doing.get(key) ?? 'rests';
    const isReopened = row.kind === 'task' && state.reopened.has(agentTerminalOf(row.task)?.id ?? '');
    return { isReopened, doing: seenDoing(does, state.startingSinceMs[key], nowMs) };
  };
  const projects = useTaskProjects(monitor.root);
  const ownFolder = monitor.worktrees.find(({ mainCheckout }) => mainCheckout)?.id;
  // An agent without a name goes by its branch, which the project says over the row of one in its own folder.
  const nameOf = (row: WorkRow) => {
    if (row.kind === 'task') return rowNameOf(row);
    const { name, agent } = row.session;
    return name === '' || (agent.worktreeId === ownFolder && name === agent.branch) ? tool(agent.tool) : name;
  };

  // Beside the list a task's agent has the task's name, as in it, and keeps it once it ended.
  const listedApart = [...work.elsewhere, ...work.inside];
  const taskNames = JSON.stringify(taskNamesOf(work.rows, monitor));
  const renamed = useMemo(() => withNames(monitor, JSON.parse(taskNames) as [string, string][]), [monitor, taskNames]);

  // What opens first is settled once, when both the tasks and who waits are known; from then on only a press opens.
  const isKnown = state.tasks !== null && !reading;
  const isShown = state.isPlaced || isKnown;
  useEffect(() => () => void desk.leave(), [desk]);
  const selectedTask = work.rows.find((row) => row.kind === 'task' && state.takenOffAtMs[row.key] === undefined && row.session !== null && row.session.key === selected?.key)?.key ?? null;
  const longestWait = work.rows.find((row) => row.kind === 'task' && waitsForPerson(row.session))?.key ?? null;
  const newest = work.rows.find((row) => row.kind === 'task')?.key ?? NEW_TASK;
  // The first drawing shows it already: a row drawn for another one would slide away under the hand.
  const [lastTask] = useState(readLastTask);
  const isOpenable = (id: string) => id === NEW_TASK || work.rows.some((row) => row.kind === 'task' && row.key === id);
  // An entry that Back brought from another screen names its task.
  const named = !state.isPlaced && address.task !== null && isOpenable(address.task) ? address.task : null;
  const opensFirst = selectedTask ?? named ?? longestWait ?? state.open ?? lastTaskOf(lastTask, state.tasks ?? [])?.id ?? newest;
  // Of the form on the page; `null` until something was chosen, so a first arrival is told from a pane that emptied by itself.
  const [presses, setPresses] = useState<number | null>(null);
  const [recentChosen, setRecentChosen] = useState<string | null>(null);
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

  useTaskAddress({ address, open: state.isPlaced ? state.open : null, isListed: isOpenable, openTask: desk.openTask, nameTask: go.nameTask });

  // The agent of the open task that just ended is still the task's, not another terminal's.
  const isOpenTasks = work.rows.some((row) => row.kind === 'task' && row.key === state.open && row.session === null && selected !== null && row.here.includes(selected.key));
  // Nor is it one whose task was just deleted or taken off, while the row under it opens.
  const isOfOneTakenOff = selected !== null && work.rows.some((row) => row.kind === 'task' && state.takenOffAtMs[row.key] !== undefined && row.here.includes(selected.key));
  useEffect(() => {
    if (isOfOneTakenOff) go.select(null);
  }, [isOfOneTakenOff, go]);
  const elsewhere = place === null && selected && !selectedTask && !isOpenTasks && !isOfOneTakenOff ? ([...work.elsewhere, ...listRowsOf(monitor.board, monitor.sessions)].find(({ key }) => key === selected.key) ?? null) : null;
  const openTask = state.isPlaced ? state.open : isKnown ? opensFirst : null;
  const shown = elsewhere || place ? null : (work.rows.find((row) => row.kind === 'task' && row.key === openTask) ?? null);
  const chosen = elsewhere?.key ?? shown?.key ?? null;
  const isNothingChosen = isShown && place === null && chosen === null;
  // With no task and no session chosen a new task starts here, over the terminal of the project's own folder.
  const isUsable = unusable === undefined;
  const box = boxOf(state.boxes, NEW_TASK);
  const largeProject = useSyncExternalStore(projectDesk.subscribe, projectDesk.large);
  // The terminals of an open project open by a press on its name, also before one is in front.
  const opensTerminal = isUsable || unusable.opensTerminal || projects?.open.some(({ path }) => path === largeProject) === true;
  const meantProject = projects ? (box.project ?? projects.meant) : null;
  const project = largeProject ?? (meantProject === null || standsIn(meantProject, root) ? root : meantProject);
  const isProjectLarge = isNothingChosen && opensTerminal && largeProject !== null;
  const isStartShown = isNothingChosen && !isProjectLarge;
  const projectTabs = useSyncExternalStore(projectDesk.subscribe, () => projectDesk.of(project));
  const startables = useStartables(isNothingChosen ? project : root);
  useEffect(() => {
    if (isUsable && !isNothingChosen) void projectDesk.look(root);
  }, [isUsable, isNothingChosen, root]);
  const besideKey = JSON.stringify(projects?.open.map(({ path }) => path) ?? []);
  const gitLook = useGitLook();
  useEffect(() => {
    let isLeft = false;
    // For the branch under each name; one after another, as each asks Git.
    void (async () => {
      for (const path of JSON.parse(besideKey) as string[]) if (!isLeft) await projectDesk.seeStart(path);
    })();
    return () => void (isLeft = true);
  }, [besideKey, gitLook]);
  useEffect(() => void startedPrograms.look(), [nowMs]);
  // An agent that runs in a tab of the project's folder is the tab's, not one of a terminal elsewhere.
  const maybeInTabs = [...work.inside, ...work.elsewhere, ...work.rows.flatMap((row) => (row.kind === 'session' ? [row.session] : [])), ...(elsewhere ? [elsewhere] : [])].flatMap(({ agent }) => (agent.terminal === 'atlas' && agent.pid !== null ? [agent.pid] : []));
  const inTabsKey = maybeInTabs.join();
  useEffect(() => {
    if (inTabsKey !== '') void projectDesk.seePrograms();
  }, [inTabsKey, projectTabs.tabs, nowMs]);
  useSyncExternalStore(projectDesk.subscribe, projectDesk.programsSeen);
  const tabOf = ({ agent }: ListRow) => {
    // One of another project is told by its terminal, one of the project in front by its program.
    const project = agent.worktreeId === null ? null : projectDesk.projectWith(agent.worktreeId);
    if (project !== null) return { project, id: agent.worktreeId! };
    return agent.terminal === 'atlas' && agent.pid !== null ? projectDesk.tabOf(agent.pid) : null;
  };
  const placeOf = (session: ListRow) => tabOf(session)?.project ?? monitor.root;
  const inTabs = work.inside.filter((session) => tabOf(session) !== null);
  // One that waits stands among the rows.
  const maybeInFront = [...inTabs, ...work.rows.flatMap((row) => (row.kind === 'session' ? [row.session] : []))];
  const inFrontTab = isProjectLarge && projectTabs.shown !== null ? (maybeInFront.find((session) => tabOf(session)?.id === projectTabs.shown)?.key ?? null) : null;
  const terminalTab = useTerminalTab();
  const [chosenBefore, setChosenBefore] = useState<string | null>(null);
  if (chosenBefore !== chosen) {
    setChosenBefore(chosen);
    // What was open may go by itself: the box then takes no typing meant for it.
    if (chosen !== null) setPresses(0);
  }

  // What ended in the conversation the person is looking at is seen, in a task or in another terminal. Asked again on Monitor's clock, for the window that comes back to the front.
  const inView = elsewhere ?? (shown?.kind === 'task' ? shown.session : null);
  const unseenKey = inView?.agent.state === 'finished' || inView?.agent.state === 'endedWithWork' ? inView.agent.seenKey : null;
  const { onSeen } = monitor.actions;
  useEffect(() => {
    if (unseenKey && document.hasFocus()) onSeen(unseenKey);
  }, [unseenKey, onSeen, nowMs]);

  /** The session that is open now, for a press that ends later. */
  const onShow = useRef<string | null>(null);
  useLayoutEffect(() => {
    onShow.current = place ? null : selectedKey;
    return () => void (onShow.current = null);
  }, [place, selectedKey]);

  const select = (session: ListRow | null) => {
    const key = session?.key ?? null;
    if (place) go.openTab('sessions', { session: key });
    else if (key !== (selected?.key ?? null)) go.select(key);
  };
  /** Before `next` opens: what is on show stays behind for Back. The page of a new task is only passed through, and a place makes its own entry. */
  const stepTo = (next: string) => {
    if (place === null && chosen !== null && chosen !== next) go.step();
  };
  const show = (row: Extract<WorkRow, { kind: 'task' }>) => {
    stepTo(row.key);
    followed.current = row.session?.key ?? null;
    desk.openTask(row.key);
    // Only Monitor's own sessions have a place in the address.
    select(monitor.sessions.some(({ key }) => key === row.session?.key) ? row.session : null);
  };
  /** The terminals of a project's own folder over the whole page. */
  const showProject = (path: string, tab?: string) => {
    desk.openTask(NEW_TASK);
    select(null);
    if (tab !== undefined) projectDesk.choose(path, tab);
    projectDesk.enlarge(path);
    if (webTabs.of(ofProject(path)).shown === null) projectDesk.focus(path);
  };
  const openProject = (path: string, tab?: string) => {
    stepTo(NEW_TASK);
    showProject(path, tab);
  };
  const projectOnShow = shown?.kind === 'task' ? projects?.open.find(({ path }) => isSameProject(path, shown.task.repository))?.path : undefined;
  /** The page a task starts on, with the cursor in its sentence. */
  const startNew = (pressed?: string) => {
    // With no project pressed it is meant for the one of the work on show, unless a sentence already waits for another.
    const path = pressed ?? (box.text.trim() === '' ? projectOnShow : undefined);
    if (path !== undefined && path !== (meantProject ?? root)) desk.editBox(NEW_TASK, { project: path, branch: null, startsFrom: null, goesOnWith: null, account: null, place: null, model: null, rules: null, preview: null, newBranch: null, refusal: null });
    stepTo(NEW_TASK);
    projectDesk.enlarge(null);
    desk.openTask(NEW_TASK);
    select(null);
    setPresses((before) => (before ?? 0) + 1);
  };
  /** One that is in the list already comes back into sight there, as does the project of a folder inside it. */
  const addProject = (picked: string) => {
    const there = projects ? projects.open.find(({ path }) => isSameProject(path, picked))?.path : isSameProject(root, picked) ? root : undefined;
    if (there === undefined) addedProjects.add(picked);
    hiddenProjects.remove(there ?? picked);
    startNew(there ?? picked);
    return there ?? picked;
  };
  useTicketToStart(desk, addProject);
  // One chosen from elsewhere, as in the menu bar, goes to its tab as well. No step: Back would lead here again.
  const chosenTab = elsewhere && tabOf(elsewhere);
  const chosenTabId = chosenTab?.id ?? null;
  const leadToTab = useEffectEvent(() => {
    if (chosenTab) showProject(chosenTab.project, chosenTab.id);
  });
  useEffect(() => {
    if (chosenTabId !== null) leadToTab();
  }, [chosenTabId]);
  const open = (row: WorkRow) => {
    if (row.kind === 'session') {
      const tab = tabOf(row.session);
      if (tab !== null) return openProject(tab.project, tab.id);
      stepTo(row.key);
      return select(row.session);
    }
    show(row);
    // What waits for the person stands in its agent's tab.
    if (waitsForPerson(row.session)) desk.showTerminal(row.key, null);
    const terminal = shownPlainOf(row.task, desk.read().shown) ?? stageTerminalOf(row.task);
    if (terminal && webTabs.of(ofTask(row.key)).shown === null) desk.terminal(terminal.id).focus();
    file.chose(terminal?.id ?? null);
  };

  useOpenArrivingTask(isWhereArrived, state.isPlaced ? state.tasks : null, (id) => {
    const row = work.rows.find(({ key }) => key === id);
    if (row?.kind !== 'task') return;
    show(row);
    desk.showTerminal(id, null);
  });

  const isComputerOpen = useIsComputerPanelOpen();
  const freeGb = useLowDisk(monitor.root, monitor.visible && unusable === undefined && !isComputerOpen);
  const treesSay = useTreesWords(monitor);
  useTellTheBar(unusable === undefined && !reading ? monitor.worktrees.length : null, treesSay, freeGb);

  const task = shown?.kind === 'task' ? shown.task : null;
  useEffect(() => {
    if (task) keepLastTask(task);
  }, [task]);
  const standings = useSyncExternalStore(pageAsks.subscribe, () => pageAsks.read().standings);
  useEffect(() => answeredAgentsOf(work.rows, standings).forEach(desk.sawAnswer));
  useEffect(() => sawStandings(standings), [standings]);
  const changesOf = useTaskChanges(monitor, work.rows, task?.repository ?? (isStartShown ? project : root), standings);
  const { docs } = useOpenFolderManifest();
  const titles = useMemo(() => new Map(docs.map(({ slug, title }) => [slug, title])), [docs]);
  const titleOf = (note: string) => titles.get(note) || note;
  const taskName = (id: string) => {
    const row = work.rows.find(({ key }) => key === id);
    return row ? nameOf(row) : null;
  };
  // Only in a worktree of the repository is it known what it left, and only something left gets a panel.
  const leftThere = elsewhere === null ? [] : leftBy(elsewhere, monitor);
  const changesThere = leftThere.some(isLeft);
  // An agent that still writes in the same worktree would have its half-written files committed.
  const othersRestIn = ({ id }: LeftTree, key: string | null, taskId: string | null = null) =>
    [...listRowsOf(monitor.board, monitor.sessions), ...listRowsOf(monitor.inTasks.board, monitor.inTasks.sessions)].every((other) => other.key === key || other.endedAtMs !== null || !other.agent.worktreeIds.some((worktree) => worktree === id || worktree === taskId) || isAtRest(other));
  const restsThere = (tree: LeftTree) => isAtRest(elsewhere) && othersRestIn(tree, elsewhere?.key ?? null);
  const { room, open: stands, press: fold, listRef, resultRef, listButtonRef, resultButtonRef } = usePanels(task !== null || (changesThere && 'both'));
  const listWidth = useListWidth(room);
  const page = useRef<HTMLElement>(null);
  // The place first, as its own row does: a session open before it, or marked on it, is then in the pane.
  useScreenEscape(selected !== null || place !== null, () => {
    if (place) go.openTab('sessions');
    else go.select(null);
    // The keyboard stays by what it left; one that typed in a terminal goes back to it.
    if (desk.focused() !== null) return;
    if (place) document.querySelector<HTMLElement>('[data-place="worktrees"]')?.focus({ preventScroll: true });
    else listRef.current?.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(chosen ?? '')}"]`)?.focus({ preventScroll: true });
  });
  // Asked for on one session: another one opened later is not scrolled to its commits.
  const [commitsAskedOf, setCommitsAskedOf] = useState({ key: '', times: 0 });
  const commitsAsked = commitsAskedOf.key === elsewhere?.key ? commitsAskedOf.times : 0;
  const hasResultBeside = task !== null || (changesThere && room === 'both');
  const plain = task && shownPlainOf(task, state.shown);
  const showsMarks = task !== null && !stands.result;
  const agentId = task && agentTerminalOf(task)?.id;
  const web = useWebTabs(task ? ofTask(task.id) : isNothingChosen ? ofProject(project) : null);
  /** It stands over the terminals of the task, or of the project's folder once that fills the page. */
  const webTab = task || isProjectLarge ? web.shown : null;
  const inSight = task && !webTab && (plain ?? stageTerminalOf(task))?.id;
  const changes = task && changesOf(task);
  const agentsElsewhere = new Map(work.rows.flatMap((row) => (row.kind === 'task' && row.session && runsElsewhere(row.task, row.session) ? [[row.task.id, row.session.agent.state] as const] : [])));
  const leftOf = useLeftOfTasks({ tasks: work.rows.flatMap((row) => (row.kind === 'task' ? [row.task] : [])), open: task, changes, standings, elsewhere: agentsElsewhere, listedAtMs: monitor.sessionsReadAtMs }, monitor);
  const left = task && leftOf(task);
  const arranged = usePanelOrder(task?.id ?? null, changes);
  const paths = (arranged?.parts ?? []).flatMap(({ files }) => files.map(({ path }) => path));
  // Of an agent whose list was not read just now nothing is known, so it is not known to rest.
  const agent = shown?.kind === 'task' && !reading && monitor.sessionList === 'read' ? (shown.session?.agent ?? null) : null;
  const agentTalk = useAgentTalk({ task: task?.id ?? null, terminal: agentId ?? null, isRunning: (task && agentTerminalOf(task)?.isRunning) === true, isListed: shown?.session?.agent.isListed === true, isContinued: agentId != null && state.continued.has(agentId) });
  const heardStanding = useRowStanding(agentTalk);
  const [recordOpen, setRecordOpen] = useState<{ terminal: string; subagent: string } | null>(null);
  const subagentOpen = recordOpen && !plain && !webTab && recordOpen.terminal === agentId ? recordOpen.subagent : null;
  const subagentsNow: SubagentsNow = { running: agent?.allSubagents ?? null, readAtMs: monitor.sessionsReadAtMs };
  const turnTo = (to: TalkPlace) => {
    setRecordOpen(null);
    agentTalk.choose(to);
  };
  const openAsks = useSyncExternalStore(pageAsks.subscribe, () => pageAsks.read().asks);
  const standsOf = (row: WorkRow): RowStanding | null => {
    if (row.kind !== 'task' || isFolderAway(row.task)) return null;
    // Of the open task its conversation tells it first.
    const says = (row.key === task?.id ? heardStanding : null) ?? rowStandingApart(standings[agentTerminalOf(row.task)?.id ?? ''], openAsks);
    return withThoseAtWork(says, row.session?.agent.allSubagents ?? [], monitor.sessionsReadAtMs);
  };
  /** Whether its row says that Claude Code waits, though nothing it was told of does. */
  const asksInTerminal = (row: WorkRow): boolean => {
    const heard = standsOf(row);
    return waitsForPerson(row.session) && (heard === null || asksSinceDone(heard, true, monitor.sessionsReadAtMs, nowMs));
  };
  const { ends: cameOfTasks, settle, isTold: areEndsTold } = useTaskEnds(state.tasks ?? [], standings);
  const cameOf = (row: WorkRow) => {
    if (row.kind !== 'task') return null;
    const heard = standsOf(row);
    const rowStands = asksSinceDone(heard, waitsForPerson(row.session), monitor.sessionsReadAtMs, nowMs) ? null : heard;
    const waits = rowStands ? rowStands.is === 'waits' : waitsForPerson(row.session) || openAsks.some((ask) => ask.task === row.key);
    return cameInRow(row.task, cameOfTasks.get(row.key), { session: row.session, spell: spellOf(row), stands: rowStands, waits, isStopping: state.stopping.has(row.key) });
  };
  const thatRun = useTasksThatRun(work.rows, monitor);
  const restOf = (row: WorkRow) => {
    if (row.kind !== 'task') return null;
    const stands = standsOf(row);
    const isBusy = thatRun.has(row.key) || state.stopping.has(row.key) || state.removing.has(row.key) || stands?.is === 'waits' || waitsForPerson(row.session) || openAsks.some((ask) => ask.task === row.key);
    return restOfRow({ task: row.task, session: row.session, spell: spellOf(row), stands, came: cameOf(row), end: cameOfTasks.get(row.key), seenGoneAtMs: state.endedAtMs[row.key] ?? null, isBusy });
  };
  const cameHere = shown ? cameOf(shown) : null;
  const unreadWords = useRowWords(cameHere?.isUnread && !isCalm(cameHere.says) ? cameHere.says : null, nowMs);
  const marks = useResultMarks(unreadWords, task && changesOf(task), taskName);
  const isInTalk = agentTalk.place === 'talk';
  const taskInTalk = useTaskInTalk();
  const heardHere = agentTalk.offer === 'both' && agentTalk.resumes === null ? agentId : null;
  useEffect(() => {
    if (heardHere) desk.sawBegin([heardHere]);
  }, [desk, heardHere]);
  useEffect(() => {
    const look = () => desk.sawBegin(pageAsks.read().asks.map(({ terminal }) => terminal));
    look();
    return pageAsks.subscribe(look);
  }, [desk]);
  const canChoosePlace = !plain && !webTab && (agentTalk.offer === 'both' || agentTalk.offer === 'waits');
  useTypingShortcuts([{ combo: placeKey(), inFields: true, disabled: !canChoosePlace, onFire: () => turnTo(isInTalk ? 'terminal' : 'talk') }]);
  const openFile = useOpenFile({ task, agent, desk, enterAtMs: state.enterAtMs[agentId ?? ''], list: changes, paths, panelRef: resultRef, nameRef: nameButton, isInTalk });
  // A file stands over the agent's terminal, so its press brings that tab forward.
  const file = { ...openFile, press: (path: string) => {
    if (task) desk.showTerminal(task.id, null);
    setRecordOpen(null);
    openFile.press(path);
  } };
  // Whoever typed in a terminal, went to another screen or to this computer and came back types on in it.
  const hasArrived = useRef(false);
  useEffect(() => {
    if (place) hasArrived.current = false;
    if (!isShown || place || hasArrived.current) return;
    hasArrived.current = true;
    if (webTab) return;
    if (isProjectLarge) projectDesk.focus(project);
    else if (inSight && inSight === desk.focused()) desk.terminal(inSight).focus();
  });
  const fileView = file.view;
  const focusFile = () => {
    const text = fileView?.textRef.current ?? null;
    text?.focus({ preventScroll: true });
    return text !== null;
  };
  const onFocus = ({ target }: FocusEvent<HTMLElement>) => {
    // The page's own focus on arrival stands on a heading, which nobody types in.
    if (target.tabIndex < 0) return;
    desk.keepFocus(target.closest('[data-open-file], [data-work-ask], [data-work-talk]') ? null : (target.closest<HTMLElement>('[data-terminal]')?.dataset.terminal ?? null));
    file.onFocusMoved(target);
  };
  const onBlur = ({ relatedTarget }: FocusEvent<HTMLElement>) => {
    if (relatedTarget === null && document.hasFocus()) file.onFocusLost();
  };
  const waiting = stands.list ? [] : work.rows.filter((row) => row.key !== chosen && waitsForPerson(row.session));
  const longest = waiting[0];
  // The key that leaves a terminal goes to the task's row, or to its name while the list is folded.
  const leave = () => (listRef.current?.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(isProjectLarge ? folderRowKey(project) : isStartShown ? NEW_TASK : (chosen ?? ''))}"]`) ?? nameButton.current)?.focus();

  const lost = task && lostPlaceOf(task);
  const takesOffBelow = task !== null && lost !== null && offersTakeOff(placeWords(task, lost));

  const end = task && cameOfTasks.get(task.id);
  // An agent that left and runs again is not away: what it said stands with its age, and an end with no words is over.
  const isBack = task !== null && task.terminals.some(runsAgent);
  const hasCame = end && !(isBack && end.came.told.kind === 'nothing' && headOf(end.came).is === 'left');
  const isMeanwhile = end !== null && end !== undefined && isSaidMeanwhile(Date.parse(end.came.at), agent?.allSubagents ?? []);
  const came = hasCame && !isMeanwhile ? <WhatCameBlock end={end} isBack={isBack} isSaidBeside={task !== null && taskInTalk === task.id} isWorking={task !== null && standings[agentTerminalOf(task)?.id ?? '']?.stands === 'works'} nowMs={nowMs} files={{ listed: paths, openPath: file.openPath, press: file.press }} titleOf={titleOf} onSettle={(id, as) => void settle(end.task, id, as)} /> : null;

  const taskRow = shown?.kind === 'task' ? shown : null;
  const restsHere = (tree: LeftTree) => taskRow !== null && isAtRest(taskRow.session, { of: taskRow.task, spell: spellOf(taskRow), stands: standsOf(taskRow) }) && othersRestIn(tree, taskRow.session?.key ?? null, taskRow.task.id);
  const leftOfTask = task && left && !isTidiedAway(task) ? <NextStep key={`next-${task.id}`} form={stands.result ? 'card' : 'row'} task={task} tree={left.trees[0] ?? null} base={left.base} isAtRest={left.trees.every(restsHere)} isAsked={standings[agentTerminalOf(task)?.id ?? '']?.stands === 'asks'} isElsewhere={runsElsewhere(task, shown?.session ?? null)} onContinue={(words) => desk.continueTask(task.id, words)} nowMs={nowMs} /> : null;
  const standsHere = shown ? standsOf(shown) : null;
  const isAtWork = standsHere ? standsHere.is === 'works' || standsHere.is === 'waits' : agent?.state === 'working' || waitsForPerson(shown?.session ?? null);
  const subagents = task && agentId ? (
    <TaskSubagents
      key={agentId}
      agentTalk={agentTalk}
      now={subagentsNow}
      isAtWork={isAtWork}
      open={plain || webTab ? undefined : subagentOpen}
      nowMs={nowMs}
      onOpen={(subagent) => {
        desk.showTerminal(task.id, null);
        setRecordOpen(subagent === null ? null : { terminal: agentId, subagent });
        if (subagent === null && subagentOpen === null && !isInTalk) desk.terminal(agentId).focus();
      }}
    />
  ) : null;

  const ofRules = useTranslations('ruleVersions');
  // An answer was seen to end on it: a version that began nothing was not tried.
  const tried = task?.rules && hasCame && headOf(end.came).is === 'finished' ? task : null;
  const askedVersion = versionToAskAbout(useSavedRules(tried?.repository ?? null, tried?.id), tried);
  const keepRules = tried?.model && askedVersion !== null ? <KeepRulesAsk key={tried.id} project={tried.repository} model={tried.model} version={askedVersion} /> : null;

  // Work has the page itself, so the key and every press for a new task lead to its sentence.
  const isUnusable = unusable !== undefined && !unusable.opensTerminal && !projects && !state.tasks?.length;
  useClaimShellKey('newWorktree', !isUnusable);
  const takeTheKey = useEffectEvent(() => {
    if (!newWorktreeWindow.isOpen() || isUnusable) return;
    newWorktreeWindow.close();
    startNew();
  });
  useEffect(() => newWorktreeWindow.subscribe(() => takeTheKey()), []);
  const newWorktree: DeskFormProps = {
    repository: monitor.root,
    repositoryName: monitor.root === '' ? undefined : (projects?.nameOf(monitor.root) ?? folderName(monitor.root)),
    projects,
    unusable: unusable?.says,
    waiting: useAskingTasks(work.rows.filter((row) => row.kind === 'task' && waitsForPerson(row.session)).map(({ key }) => key)),
    onChooseFolder,
    uncommittedOf: (folder) => {
      const worktree = monitor.worktrees.find(({ path }) => path === folder);
      return (worktree && monitor.activity.get(worktree.id)?.uncommitted) ?? null;
    },
    onTask: (id) => {
      const row = work.rows.find(({ key }) => key === id);
      if (row?.kind === 'task') return show(row);
      desk.openTask(id);
      select(null);
    },
    onOutside: (worktree, repository) => arrivingSession.write({ worktree, repository, isOfOpenFolder: repository === monitor.root }),
  };
  const projectNameOf = (path: string) => projects?.nameOf(path) ?? folderName(path);
  // A session of the list says itself what its worktree holds.
  const listedIn = new Set([...work.elsewhere, ...work.rows.flatMap(({ session }) => (session ? [session] : []))].flatMap(({ agent }) => agent.worktreeId ?? []));
  const { accounts } = useStartAccounts(isUsable ? root : null);
  const agentNameOf = (row: WorkRow): string | null => {
    const agent = row.session?.agent.tool ?? 'claudeCode';
    if (row.kind === 'task' && row.task.isWithoutAgent && !row.session) return null;
    if (row.kind !== 'task' || agent !== 'claudeCode' || accounts.length < 2) return tool(agent);
    return row.task.account?.name ?? accounts.find(({ id }) => id === terminalAccount)?.name ?? t('start.terminalAccount');
  };
  const passing = usePassing({
    from: shown?.kind === 'task' ? shown : null,
    rows: work.rows,
    project: task ? projectNameOf(task.repository) : '',
    accounts,
    standings,
    asks: (row) => standsOf(row)?.is === 'waits' || waitsForPerson(row.session) || openAsks.some((ask) => ask.task === row.key),
    glyphOf: (row) => glyphOf(row.task, row.session, spellOf(row), standsOf(row)),
    nameOf,
    agentNameOf,
    open: (row, terminal) => {
      show(row);
      desk.showTerminal(row.key, null);
      desk.terminal(terminal).focus();
    },
  });
  const recentTasksOf = (at: string): RecentTask[] => work.rows.flatMap((row) => {
    if (row.kind !== 'task' || row.task.phase.is !== 'ready' || state.takenOffAtMs[row.key] !== undefined) return [];
    const { task: one } = row;
    if (!standsIn(one.repository, at) && !standsIn(at, one.repository)) return [];
    const stands = standsOf(row);
    const waits = stands?.is === 'waits' || waitsForPerson(row.session) || openAsks.some((ask) => ask.task === row.key);
    const read = changesOf(one);
    const end = cameOfTasks.get(row.key);
    return [{
      id: row.key,
      branch: one.branch,
      name: nameOf(row),
      task: one,
      isAtRest: !waits && !state.stopping.has(row.key) && lostPlaceOf(one) === null && isAtRest(row.session, { of: one, spell: spellOf(row), stands }),
      hasLanded: read === null ? null : read.kind === 'read' && read.landed === 'whole',
      isUnchanged: read?.kind === 'read' && read.files.length === 0,
      atMs: end ? Date.parse(end.came.at) : one.startedAt,
      changes: read,
      end,
      left: leftOf(one).trees[0] ?? null,
      baseBranch: leftOf(one).base || 'main',
    }];
  });
  const below = (form: WorktreeForm) => {
    if (form.place === null || form.unusable !== undefined) return null;
    if (form.box.place && form.press.does === 'create' && !form.box.opensTerminalOnly) return <PlaceMeeting project={form.place} place={form.box.place} onOpenTask={newWorktree.onTask} />;
    const { place: at } = form;
    const isRead = standsIn(at, root) || standsIn(root, at);
    return (
      <RecentWork
        key={at}
        form={form}
        worktrees={isRead ? monitor.worktrees.filter(({ id }) => !listedIn.has(id)) : []}
        tasks={recentTasksOf(at)}
        commitsOf={(id) => (monitor.activity.get(id)?.commits ?? []).map(({ subject }) => subject)}
        titleOf={titleOf}
        onChosen={() => setPresses((before) => (before ?? 0) + 1)}
        onOpenTask={(one) => {
          newWorktree.onTask(one.id);
          if (canGoOn(one)) void desk.continueTask(one.id);
        }}
        chosen={recentChosen}
        onChoose={setRecentChosen}
        nowMs={nowMs}
      />
    );
  };
  const focusTab = () => {
    if (task && webTabs.of(ofTask(task.id)).shown !== null) return web.focus();
    const now = task && (shownPlainOf(task, desk.read().shown) ?? stageTerminalOf(task));
    // A record stands over its agent's terminal: the keys scroll what is read, and go to the terminal once it closes.
    const read = now && now.id === recordOpen?.terminal ? document.querySelector<HTMLElement>('[data-subagent-record] [role="log"]') : null;
    if (read) read.focus({ preventScroll: true });
    else if (now) desk.terminal(now.id).focus();
  };

  const computer = <ComputerPanel monitor={renamed} readsLine={readsLine} onChooseFolder={unusable && !unusable.isGranted ? onChooseFolder : undefined} />;
  if (isUnusable) return <>{state.tasks === null ? unusable.unknown : unusable.withoutTasks}{computer}</>;
  const hasBoard = unusable === undefined;
  const behind = work.rows.find(({ key }) => key === openTask);
  const behindBoard = behind ? nameOf(behind) : projectNameOf(project);
  const columns = (
    <>
      {place ? null : (
        <div className="absolute inset-y-0 flex items-center" style={{ left: `calc(var(--work-list-w) + ${LIST_BUTTON_X}px)` }}>
          <PanelButton ref={listButtonRef} panel="list" isOpen={stands.list} onPress={() => fold('list')} />
        </div>
      )}
      <div className="absolute inset-y-0 right-2 flex items-center gap-4" style={{ left: `calc(var(--work-list-w) + ${HEAD_X}px)` }}>
        {hasBoard ? <BoardTab isOpen={place !== null} onPress={() => go.openTab(place ? 'sessions' : 'worktrees')} /> : null}
        {place ? <BackTab name={behindBoard} onPress={() => go.openTab('sessions')} /> : null}
        {task ? (
          <TaskTabs
            key={task.id}
            task={task}
            name={nameOf(shown!)}
            shownPlain={plain?.id ?? null}
            isAsking={standsHere?.is === 'waits' || (standsHere === null && waitsForPerson(shown?.session ?? null))}
            web={web}
            state={state}
            agents={startables?.agents ?? []}
            idPrefix={TABS}
            isTakenOffBelow={takesOffBelow}
            onFocus={focusTab}
            nameRef={nameButton}
          />
        ) : elsewhere ? <h2 title={elsewhere.name} className={cn(NAME_CLASS, 'flex items-center')}><span className="truncate">{elsewhere.name}</span></h2> : isNothingChosen && opensTerminal ? <ProjectTabs key={project} project={project} name={projectNameOf(project)} tabs={projectTabs} isLarge={isProjectLarge} web={web} startables={startables} idPrefix={TABS} /> : null}
        {task && projects && !standsIn(task.repository, root) ? <span title={task.repository} data-testid="work-of-project" className={cn('min-w-0 max-w-32 shrink-999 text-body leading-body text-[color:var(--color-text-secondary)]', GONE_UNDER_ITS_LEAST_WIDTH)}><span className="flex h-7 min-w-14 max-w-full items-center"><span className="truncate">{projects.nameOf(task.repository)}</span></span></span> : null}
        {task ? <span title={task.folder} data-testid="work-branch" className={cn('-ml-1 min-w-0 max-w-80 shrink-999 text-[color:var(--color-text-tertiary)]', GONE_UNDER_ITS_LEAST_WIDTH)}><TaskBranch task={task} isInGit={isInGit && monitor.worktrees.some(({ path }) => path === task.folder)} /></span> : null}
        {task ? <TaskTicket task={task} shown={ticketsOf} /> : null}
        {elsewhere?.agent.tool === 'atlas' ? <span className="flex-none text-body leading-body text-[color:var(--color-text-tertiary)]">{tool('atlas')}</span> : null}
        {task?.rules && !task.rules.refused ? <span data-testid="work-rules" title={task.terminals.some(runsAgent) ? ofRules('whileRuns', { number: task.rules.version }) : undefined} className="flex-none text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{ofRules('rules', { number: task.rules.version })}</span> : null}
        {longest && !place && waitsForPerson(longest.session) ? <WaitingMark name={projects ? `${projects.nameOf(longest.kind === 'task' ? longest.task.repository : placeOf(longest.session))} · ${nameOf(longest)}` : nameOf(longest)} session={longest.session} more={waiting.length - 1} nowMs={nowMs} onPress={() => open(longest)} /> : null}
        <span className="flex-1" />
        <SizeOffer terminal={inSight && (plain || !isInTalk) ? desk.terminal(inSight) : isProjectLarge && !webTab && projectTabs.shown ? projectDesk.terminal(projectTabs.shown) : null} />
        {isProjectLarge ? <IconButton label={t('start.shrink')} title={t('start.shrink')} size="md" data-testid="work-terminal-shrink" onClick={() => startNew()}><Minimize2 size={ICON_SIZE.md} aria-hidden /></IconButton> : null}
        {place ? <BoardCleanup monitor={monitor} /> : null}
        {/* Beside the worktrees too: on Linux this computer has no row, and nowhere else are the sessions switched on again. */}
        {place && readsLine ? <WorkStatusReads line={readsLine} choices={monitor.switches} /> : null}
        {/* Over the open result, so that what is said of a terminal stands over the terminal; it gives way before anything is cut. */}
        {hasResultBeside && stands.result ? <span className="-ml-4 min-w-0 shrink-999 basis-[calc(clamp(20rem,22vw,23.75rem)-34px)]" /> : null}
        {canChoosePlace || (!plain && !webTab && agentTalk.offer === 'first') ? <TalkSwitch place={agentTalk.place} isLocked={!canChoosePlace} onChoose={turnTo} /> : null}
        {hasResultBeside ? (
          <PanelButton
            ref={resultButtonRef}
            panel="result"
            isOpen={stands.result}
            onPress={() => fold('result')}
            said={showsMarks ? marks.map(({ said }) => said).join(', ') : undefined}
            marks={showsMarks && marks.length > 0 ? <span className="motion-swap-in motion-reduce:[animation:none] flex items-center gap-3.5 whitespace-nowrap pl-2 pr-3.5 text-body leading-body">{marks.map(({ key, shown: mark }) => <span key={key} data-mark={key}>{mark}</span>)}</span> : null}
          />
        ) : null}
      </div>
    </>
  );

  const isResultBeside = stands.result && hasResultBeside;
  const board = place ? (
    <BoardStage
      monitor={renamed}
      agents={[...work.rows, ...listedApart.map((session): WorkRow => ({ kind: 'session', key: session.key, session }))]
        .filter((row) => hasWorktree(row) && state.takenOffAtMs[row.key] === undefined)
        .map((row) => boardAgentOf(row, { nameOf, spellOf, standsOf, asks: openAsks, changes: row.kind === 'task' ? changesOf(row.task) : null, left: row.kind === 'task' ? leftInRow(leftOf(row.task)) : null }))}
      conflicts={conflicts}
      notice={notice}
      changesOf={(row) => (row.kind === 'task' ? changesOf(row.task) : null)}
      projectOf={(row) => (row.kind === 'task' && !standsIn(row.task.repository, root) ? projectNameOf(row.task.repository) : null)}
      onEnter={open}
      onGoOn={(branch) => {
        startNew(root);
        desk.editBox(NEW_TASK, { goesOnWith: `refs/heads/${branch}`, preview: null });
      }}
      onNew={() => startNew()}
    />
  ) : null;
  return (
    <main id="main" ref={page} style={{ '--work-list-w': `${listWidth.width}px` } as CSSProperties} onFocus={onFocus} onBlur={onBlur} onKeyDownCapture={file.stopHeldKey} data-work-status-surface data-work-screen aria-busy={!isKnown} className="topology-ui-scale flex h-full min-h-0 flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]">
      <PageHeaderBar title={t('screen')} columns={{ from: listWidth.width + LIST_BUTTON_X - 8, content: columns }} />
      <div className="flex min-h-0 flex-1">
        {stands.list && !place ? (
          <WorkList
            ref={listRef}
            monitor={monitor}
            list={work}
            inTabs={inTabs}
            placeOf={placeOf}
            chosen={chosen ?? inFrontTab}
            isNewShown={isStartShown}
            width={listWidth}
            // Straight to the page while the hand moves: the screen is worked out anew once it lets go.
            onWidth={(width) => page.current?.style.setProperty('--work-list-w', `${listWidth.held(width)}px`)}
            projects={projects?.open ?? (opensTerminal ? [{ path: root, name: projectNameOf(root) }] : [])}
            openFolder={isProjectLarge ? project : null}
            branchOf={(path) => projectDesk.of(path).start?.branch}
            onOpenFolder={openProject}
            onAddProject={addProject}
            continuesThere={task && canGoOn(task) ? task.id : null}
            state={state}
            spellOf={spellOf}
            standsOf={standsOf}
            cameOf={cameOf}
            restOf={restOf}
            isRead={isKnown}
            areEndsTold={areEndsTold}
            agentNameOf={agentNameOf}
            tellsAccounts={accounts.length > 1}
            leftOf={(one) => leftInRow(leftOf(one))}
            changesOf={changesOf}
            nameOf={nameOf}
            projectNameOf={projectNameOf}
            notice={<><LostLines lost={state.lost} isKeptOn={state.isLostKeptOn} onClear={() => void desk.clearLost()} />{notice}</>}
            onNew={startNew}
            onChoose={open}
            onContinue={(id) => {
              const row = work.rows.find(({ key }) => key === id);
              if (row?.kind === 'task') show(row);
              void desk.continueTask(id);
            }}
            onPutBack={(id) => void desk.putBack(id)}
            onDrawn={desk.sawRows}
          />
        ) : null}
        {board ?? <div className="flex min-w-0 flex-1">
          <Area left={stands.list ? 'pane' : 'sheet'} right={isResultBeside ? 'pane' : 'sheet'} className="flex-1">
            {webTab ? (
              <WebStage key={webTab.id} tab={webTab} terminals={task ? task.terminals.filter(({ isRunning }) => isRunning).map(({ id }) => id) : projectTabs.tabs.map(({ id }) => id)} idPrefix={TABS} name={web.nameOf(webTab)} fieldRef={web.fieldRef} />
            ) : elsewhere ? (
              <ElsewhereStage
                key={elsewhere.key}
                monitor={renamed}
                session={elsewhere}
                hasPanel={changesThere}
                changed={changesThere && room !== 'both' ? <ElsewhereChanged monitor={monitor} session={elsewhere} trees={leftThere} isAtRest={restsThere} form="over" commitsAsked={commitsAsked} /> : null}
                onSeeCommits={() => {
                  if (room === 'both' && !stands.result) fold('result');
                  setCommitsAskedOf({ key: elsewhere.key, times: commitsAsked + 1 });
                }}
                onWentOn={(id) => {
                  // Whoever opened something else meanwhile stays there.
                  if (onShow.current !== elsewhere.key) return;
                  desk.openTask(id);
                  select(null);
                }}
              />
            ) : task && shown ? (
              <PassingContext value={passing}><NextStepRow value={stands.result ? null : leftOfTask}><TaskStage key={task.id} task={task} plain={plain && { id: plain.id, name: terminalTab(plain.id, desk.numberOf(plain.id)).name }} idPrefix={TABS} name={nameOf(shown)} desk={desk} state={state} isListed={shown.session?.agent.isListed === true} isUnheard={spellOf(shown).doing === 'unheard'} hasAnswered={state.answeredBack.has(agentId ?? '')} isAskedInTerminal={agentTalk.resumes === null && asksInTerminal(shown)} isElsewhere={runsElsewhere(task, shown.session)} nowMs={nowMs} onChooseFolder={onChooseFolder} onLeave={leave} file={fileView && ((isAskedAbove) => <OpenFile isInTalk={isInTalk} view={isAskedAbove ? { ...fileView, onAnswer: null } : fileView} />)} focusFile={focusFile} agentTalk={agentTalk} record={subagentOpen === null ? null : <SubagentStage key={subagentOpen} subagent={subagentOpen} agentTalk={agentTalk} now={subagentsNow} folder={task.folder} nowMs={nowMs} onClose={() => setRecordOpen(null)} />} filePath={file.openPath} goesOn={agent?.goesOn === true} sessionsReadAtMs={monitor.sessionsReadAtMs} onOpenTask={newWorktree.onTask} /></NextStepRow></PassingContext>
            ) : isNothingChosen ? (
              <>
                {isStartShown ? (
                  <NewWorktreeStage testId="work-new-task" isWide>
                    {/* On arrival the sentence has the typing focus, as from a press; the first press on New then counts as another. */}
                    <DeskForm {...newWorktree} presses={presses === null ? 1 : presses && presses + 1} below={below} nowMs={nowMs} />
                  </NewWorktreeStage>
                ) : null}
                {opensTerminal ? <ProjectStage key={project} project={project} name={projectNameOf(project)} tabs={projectTabs} isLarge={isProjectLarge} startables={startables} nameOf={(id) => terminalTab(id, projectTabs.tabs.find((tab) => tab.id === id)?.number ?? 1).name} idPrefix={TABS} onLeave={leave} /> : null}
              </>
            ) : null}
          </Area>
          {elsewhere && hasResultBeside && stands.result ? <ElsewhereChanged key={`changed-${elsewhere.key}`} ref={resultRef} monitor={monitor} session={elsewhere} trees={leftThere} isAtRest={restsThere} form="beside" commitsAsked={commitsAsked} /> : null}
          {task && stands.result ? <ResultPane key={`result-${task.id}`} ref={resultRef} subagents={subagents} isAtWork={isAtWork || (agent?.allSubagents.length ?? 0) > 0} left={leftOfTask} came={<>{came}{keepRules}</>} isTidied={isTidiedAway(task)} read={changes} arranged={arranged} file={file} taskName={taskName} titleOf={titleOf} nowMs={nowMs} /> : null}
        </div>}
      </div>
      <p role="status" data-testid="work-file-closed" className="sr-only">{file.closed === null ? null : t('file.closed', { name: file.closed })}</p>
      <MonitorSpeech monitor={monitor} />
      <NewProjectDialog onMade={addProject} />
      {computer}
    </main>
  );
}
