import { talkBoxes } from '@/features/talk-box';
import { holdWords } from '@/shared/lib/navigation/kept-words';
import { followRunning, holdRunning } from '@/shared/lib/navigation/running-things';
import { readSavedRulesAgain } from '@/shared/lib/started-work/saved-rules';
import { projectFolder, projectTerminalPrograms, startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { endTerminal, terminalLink, terminalRunsProgram } from '@/shared/lib/terminal-host/tauri-terminal-link';
import { openTerminal, type OpenTerminal } from '@/features/terminal';

import { reportPreference } from '@/shared/lib/preferences/report-preference';
import { ticketPreference } from '@/shared/lib/preferences/ticket-preference';
import { keepStart, readKeptStart } from '../../model/work/kept-start';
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

// Atlas ends every terminal and forgets the sentence of a listed task that no agent was given, so quitting asks first.
function tellWhatEnds() {
  const { terminals, agents, holdsWords, notKept } = endsWithAtlas(workDesk.read());
  holdRunning('terminals', terminals + projectDesk.running().length);
  holdRunning('agents', agents + [...startedPrograms.read().values()].filter(({ program }) => program.agent !== null).length);
  holdRunning('notKept', notKept);
  holdWords('task-sentences', holdsWords);
}
let kept = workDesk.read().boxes[NEW_TASK];
workDesk.subscribe(() => {
  const box = workDesk.read().boxes[NEW_TASK];
  if (box && (box.text !== kept?.text || box.takes !== kept.takes)) keepStart(box);
  kept = box;
});
for (const { subscribe } of [workDesk, projectDesk, startedPrograms]) subscribe(tellWhatEnds);
followRunning(async () => void (await workDesk.refresh()));
followRunning(startedPrograms.look);
followRunning(projectDesk.askWhatRuns);
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => void (document.hidden || projectDesk.askWhatRuns()));
