import { forgetBoxesBut, talkBoxes } from '@/features/talk-box';
import { holdWords } from '@/shared/lib/navigation/kept-words';
import { followRunning, holdGoingOn, holdRunning } from '@/shared/lib/navigation/running-things';
import { readSavedRulesAgain } from '@/shared/lib/started-work/saved-rules';
import { projectFolder, projectTerminalPrograms, startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { endTerminal, terminalLink, terminalRunsProgram } from '@/shared/lib/terminal-host/tauri-terminal-link';
import { openTerminal, type OpenTerminal } from '@/features/terminal';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { pageAsks } from '@/widgets/work-monitor';

import { reportPreference } from '@/shared/lib/preferences/report-preference';
import { ticketPreference } from '@/shared/lib/preferences/ticket-preference';
import { keepStart, KEPT_PARTS, readKeptStart } from '../../model/work/kept-start';
import { goingOnOf } from '../../model/work/going-on';
import { createProjectDesk } from '../../model/work/project-desk';
import { NEW_TASK } from '../../model/work/start-boxes';
import { createStartedPrograms } from '../../model/work/started-programs';
import { createTaskFolders, pressFolder } from '../../model/work/task-folders';
import { createWorkDesk, endsWithAtlas } from '../../model/work/work-desk';
import { taskNotes } from './file/task-notes';
import { ofProject, ofTask, webTabs } from './web-desk';

/** What was started by a press in a terminal of either desk. */
export const startedPrograms = createStartedPrograms(terminalRunsProgram, Date.now);

const tasksDesk = createWorkDesk<OpenTerminal>({
  folders: { tidy: (task) => taskFolders.tidy(task), bringBack: (task) => taskFolders.bringBack(task), letGo: (task, branchTip) => taskFolders.letGo(task, branchTip) },
  link: startedWorkLink,
  open: (id) => openTerminal(terminalLink(id)),
  end: endTerminal,
  runsProgram: terminalRunsProgram,
  now: Date.now,
  newId: () => crypto.randomUUID(),
  asksReport: () => reportPreference.read() === 'ask',
  writesTicket: () => ticketPreference.read() === 'write',
  onForgotten: (task) => {
    talkBoxes.forget(task);
    taskNotes.forget(task);
  },
  onAnswered: readSavedRulesAgain,
  written: readKeptStart(),
});

/** This page's one desk: leaving Work and coming back finds every terminal as it was. */
export const workDesk: typeof tasksDesk = {
  ...tasksDesk,
  showTerminal(task, id) {
    webTabs.show(ofTask(task), null);
    tasksDesk.showTerminal(task, id);
  },
  openTerminal(task) {
    webTabs.show(ofTask(task), null);
    return tasksDesk.openTerminal(task);
  },
};
// A task that left the list takes its browser tabs with it.
tasksDesk.subscribe(() => {
  const { tasks } = tasksDesk.read();
  if (tasks === null) return;
  const listed = new Set(tasks.map(({ id }) => ofTask(id)));
  for (const place of webTabs.places()) if (place.startsWith(ofTask('')) && !listed.has(place)) webTabs.closeAll(place);
});

// A task can leave the list without a press of this run, and its words with it. A line that could not be read may be the one they belong to.
const stopLooking = tasksDesk.subscribe(() => {
  if (tasksDesk.read().tasks === null) return;
  stopLooking();
  void startedWorkLink.lost().then((told) => {
    if (told.is === 'done' && told.value.length === 0) {
      const listed = new Set(tasksDesk.read().tasks?.map(({ id }) => id));
      forgetBoxesBut(listed);
      taskNotes.forgetBut(listed);
    }
  });
});

/** The presses on the folders of the tasks: clearing one away, and making it again. */
export const taskFolders = createTaskFolders({ press: pressFolder, refresh: () => workDesk.refresh() });

const foldersDesk = createProjectDesk<OpenTerminal>({
  read: projectFolder,
  openShell: startedWorkLink.openTerminal,
  open: (id) => openTerminal(terminalLink(id)),
  end: endTerminal,
  runsProgram: terminalRunsProgram,
  programsThere: projectTerminalPrograms,
  programs: startedPrograms,
  isHidden: () => document.hidden,
});

/** The terminals in the projects' own folders, held as those of the tasks are. */
export const projectDesk: typeof foldersDesk = {
  ...foldersDesk,
  choose(project, id) {
    webTabs.show(ofProject(project), null);
    foldersDesk.choose(project, id);
  },
  openTab(project, program) {
    webTabs.show(ofProject(project), null);
    return foldersDesk.openTab(project, program);
  },
};

/** The terminals of tasks in which nothing ran when it was last asked. */
let idle: ReadonlySet<string> = new Set();

function tellWhatGoesOn() {
  const { asks, standings } = pageAsks.read();
  const inProjects = projectDesk.running().map((id) => {
    const program = startedPrograms.read().get(id)?.program.name;
    return { id, name: [folderName(projectDesk.projectWith(id) ?? ''), program].filter(Boolean).join(' · ') };
  });
  holdGoingOn(goingOnOf({ tasks: workDesk.read().tasks ?? [], idle, asks, standings, inProjects }));
}

async function askWhatRunsInTasks() {
  const shells = (workDesk.read().tasks ?? []).flatMap(({ terminals }) => terminals.filter(({ isRunning, agent }) => isRunning && agent === null));
  // eslint-disable-next-line no-restricted-syntax -- a terminal nobody could tell of counts as one in which something runs
  const runs = await Promise.all(shells.map(async ({ id }) => [id, await terminalRunsProgram(id).catch(() => null)] as const));
  idle = new Set(runs.flatMap(([id, isBusy]) => (isBusy === false ? [id] : [])));
  tellWhatGoesOn();
}

// Atlas ends every terminal and forgets the sentence of a listed task that no agent was given, so quitting asks first.
function tellWhatEnds() {
  const { terminals, agents, holdsWords, notKept } = endsWithAtlas(workDesk.read());
  holdRunning('terminals', terminals + projectDesk.running().length);
  holdRunning('agents', agents + [...startedPrograms.read().values()].filter(({ program }) => program.agent !== null).length);
  holdRunning('notKept', notKept);
  holdWords('task-sentences', holdsWords);
  // The next run does not list a task without a line of its own, so its box would have no place to stand.
  const { tasks, takenOffAtMs } = workDesk.read();
  holdWords('task-messages', (tasks ?? []).some(({ id, isKept }) => !isKept && takenOffAtMs[id] === undefined && (talkBoxes.read(id).draft.trim() !== '' || taskNotes.holds(id))));
}
let kept = workDesk.read().boxes[NEW_TASK];
workDesk.subscribe(() => {
  const box = workDesk.read().boxes[NEW_TASK];
  if (box && KEPT_PARTS.some((part) => box[part] !== kept?.[part])) keepStart(box);
  kept = box;
});
for (const { subscribe } of [workDesk, projectDesk, startedPrograms, talkBoxes, taskNotes]) subscribe(tellWhatEnds);
for (const { subscribe } of [workDesk, projectDesk, startedPrograms, pageAsks]) subscribe(tellWhatGoesOn);
followRunning(async () => {
  await workDesk.refresh();
  await askWhatRunsInTasks();
});
followRunning(startedPrograms.look);
followRunning(projectDesk.askWhatRuns);
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => void (document.hidden || projectDesk.askWhatRuns()));
