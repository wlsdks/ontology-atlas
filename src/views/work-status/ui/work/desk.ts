import { talkBoxes } from '@/features/talk-box';
import { holdWords } from '@/shared/lib/navigation/kept-words';
import { followRunning, holdRunning } from '@/shared/lib/navigation/running-things';
import { readSavedRulesAgain } from '@/shared/lib/started-work/saved-rules';
import { projectFolder, projectTerminalPrograms, startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { endTerminal, terminalLink, terminalRunsProgram } from '@/shared/lib/terminal-host/tauri-terminal-link';
import { openTerminal, type OpenTerminal } from '@/features/terminal';

import { reportPreference } from '@/shared/lib/preferences/report-preference';
import { createProjectDesk } from '../../model/work/project-desk';
import { createStartedPrograms } from '../../model/work/started-programs';
import { createTaskFolders, pressFolder } from '../../model/work/task-folders';
import { createWorkDesk, endsWithAtlas } from '../../model/work/work-desk';

/** What was started by a press in a terminal of either desk. */
export const startedPrograms = createStartedPrograms(terminalRunsProgram, Date.now);

/** This page's one desk: leaving Work and coming back finds every terminal as it was. */
export const workDesk = createWorkDesk<OpenTerminal>({
  folders: { tidy: (task) => taskFolders.tidy(task), bringBack: (task) => taskFolders.bringBack(task), letGo: (task, deletesBranch) => taskFolders.letGo(task, deletesBranch) },
  link: startedWorkLink,
  open: (id) => openTerminal(terminalLink(id)),
  end: endTerminal,
  runsProgram: terminalRunsProgram,
  now: Date.now,
  newId: () => crypto.randomUUID(),
  asksReport: () => reportPreference.read() === 'ask',
  onForgotten: talkBoxes.forget,
  onAnswered: readSavedRulesAgain,
});

/** The presses on the folders of the tasks: clearing one away, and making it again. */
export const taskFolders = createTaskFolders({ press: pressFolder, refresh: () => workDesk.refresh() });

/** The terminals in the projects' own folders, held as those of the tasks are. */
export const projectDesk = createProjectDesk<OpenTerminal>({
  read: projectFolder,
  openShell: startedWorkLink.openTerminal,
  open: (id) => openTerminal(terminalLink(id)),
  end: endTerminal,
  runsProgram: terminalRunsProgram,
  programsThere: projectTerminalPrograms,
  programs: startedPrograms,
  isHidden: () => document.hidden,
});

// Atlas ends every terminal and forgets every sentence that no agent was given, so quitting asks first.
function tellWhatEnds() {
  const { terminals, agents, holdsWords, notKept } = endsWithAtlas(workDesk.read());
  holdRunning('terminals', terminals + projectDesk.running().length);
  holdRunning('agents', agents + [...startedPrograms.read().values()].filter(({ program }) => program.agent !== null).length);
  holdRunning('notKept', notKept);
  holdWords('start-work', holdsWords);
}
for (const { subscribe } of [workDesk, projectDesk, startedPrograms]) subscribe(tellWhatEnds);
followRunning(async () => void (await workDesk.refresh()));
followRunning(startedPrograms.look);
followRunning(projectDesk.askWhatRuns);
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => void (document.hidden || projectDesk.askWhatRuns()));
