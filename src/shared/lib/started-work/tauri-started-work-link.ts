import type { AskedMap } from '@/shared/contract/work-changes';
import type { NoTerminalHere, OwnFolder, StartCommand } from '@/shared/contract/project-terminals';
import type { NewTaskSetting, UsualRules } from '@/shared/contract/new-tasks';
import '@/shared/contract/ended-sessions';
import type { SettledAs } from '@/shared/contract/task-asks';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { call } from '@/shared/lib/atlas-client/call';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import type { PickedPlace, StartedWorkLink, StartedWorkRefusal, Told } from './started-work-link';

const elsewhere: { is: 'refused'; why: StartedWorkRefusal } = {
  is: 'refused',
  why: { is: 'notSupportedHere' },
};

/** Calls one command of `src-tauri/src/app_shell/started_work.rs`. */
async function command<T>(name: string, args: Record<string, unknown> = {}): Promise<T | typeof elsewhere> {
  const invoke = nativeInvoke();
  return invoke ? invoke<T>(name, args) : elsewhere;
}

export const startedWorkLink: StartedWorkLink = {
  preview: ({ repositoryPath, message, branch, asksReport, startsFrom, place, goesOnWith, opensTerminalOnly, otherAgent, agent }) =>
    command('started_work_preview', { repositoryPath, message, branch, asksReport, startsFrom, place, goesOnWith, opensTerminalOnly, otherAgent, agent }),
  start: (box, { repositoryPath, message, branch, asksReport, ticket, account, startsFrom, place, goesOnWith, opensTerminalOnly, otherAgent, agent, model, rules }, { cols, rows }) =>
    command('started_work_start', { task: box, repositoryPath, message, branch, asksReport, ticket, account, startsFrom, place, goesOnWith, opensTerminalOnly, otherAgent, agent, model, rules, cols, rows }),
  list: () => command('started_work_list'),
  lost: () => command('started_work_lost'),
  rename: (task, name) => command('started_work_rename', { task, name }),
  continueTask: (task, message, { cols, rows }, withTheFoldersRules) => command('started_work_continue', { task, message, withTheFoldersRules, cols, rows }),
  openTerminal: (task, { cols, rows }) => command('started_work_open_terminal', { task, cols, rows }),
  end: (task) => command('started_work_end', { task }),
  repickAccount: (task, dialogTitle) => command('started_work_repick_account', { task, dialogTitle }),
  setAside: (task) => command('started_work_set_aside', { task }),
  putBack: (task) => command('started_work_put_back', { task }),
  takeOff: (task) => command('started_work_take_off', { task }),
};

const NO_TERMINAL_HERE = { 'not-supported-here': 'notSupportedHere', 'not-granted': 'notGranted', 'folder-gone': 'folderGone' } as const satisfies Record<NoTerminalHere, StartedWorkRefusal['is']>;

/**
 * The own folder of a project the person opened: its commands, and the terminals that run there. `openTerminal` takes its
 * id as it takes a task's, and no path. Rejects only when the app itself fails.
 */
export async function projectFolder(folder: string): Promise<Told<OwnFolder>> {
  if (!nativeInvoke()) return elsewhere;
  const reply = await call('project_start', { folder });
  if (reply.kind === 'failed') throw new Error(reply.failure.code);
  return reply.value.kind === 'read' ? { is: 'done', value: reply.value.project } : { is: 'refused', why: { is: NO_TERMINAL_HERE[reply.value.why] } };
}

/** The agents other than Claude Code that a task can be given to, and which are on this computer. It runs nothing. */
export const newTaskAgents = () => call('new_task_agents', {});

/** What a press can start where a terminal of this task or project folder opens, as it stands now; `null` where none can open. */
export async function terminalPlace(id: string): Promise<{ branch: string | null; commands: StartCommand[]; checks: StartCommand[] } | null> {
  const reply = await call('terminal_place', { id });
  return reply.kind === 'ok' && reply.value.kind === 'read' ? reply.value : null;
}

/** The ports that the programs of these terminals listen on; `null` where they could not be read. */
export async function terminalPorts(terminals: readonly string[]): Promise<readonly number[] | null> {
  if (terminals.length === 0) return [];
  const reply = await call('terminal_ports', { terminals: [...terminals] });
  return reply.kind === 'ok' ? reply.value.ports : null;
}

/** The numbers of the programs in each terminal of the projects' own folders. */
export async function projectTerminalPrograms(): Promise<ReadonlyMap<string, readonly number[]>> {
  const reply = await call('project_terminals', {});
  return new Map(reply.kind === 'ok' ? reply.value.terminals.map(({ terminal, programs }) => [terminal, programs]) : []);
}

/**
 * What came of each task on the list when its agent last came to rest. An end is noted before the conversation
 * says that the agent rests, so ask again when it does.
 */
export const startedWorkEnds = () => call('task_ends', {});

/** Settles the end the person saw, by its id; one that came since stays unread. The press answers once it is on the disk. */
export const settleTaskEnd = (task: string, end: string, settled: SettledAs) =>
  offerAndPress('task_end_settle', { task, end, settled });

/** Offers no more to go on with these tasks, which stay on the list. */
export const letCutOffTasksBe = (tasks: readonly string[]) => offerAndPress('cut_off_tasks_let_be', { tasks: [...tasks] });

/**
 * What each task on the list changed since its branch began, from commits and the disk together. `map` is the
 * open folder that says what a file belongs to; null gives folders alone. Asked while Work shows, one ask after
 * another: a worktree nothing was written in is not compared again.
 */
export const startedWorkChanges = (repositoryPath: string, map: AskedMap | null) => call('started_work_changes', { repositoryPath, map });

/** Which of these concepts, by their slugs, a task can be meant for in the project: those with code there, each with its folder. */
export const startedWorkPlaces = (repositoryPath: string, map: AskedMap, concepts: readonly string[]) =>
  call('started_work_places', { repositoryPath, map, concepts: [...concepts] });

/**
 * Which tasks change one place of the map now, asked before another begins there. Only while `untold` is 0 does an
 * empty list mean that no task Atlas started is there.
 */
export const startedWorkAtPlace = (repositoryPath: string, map: AskedMap, concept: string) => call('started_work_at_place', { repositoryPath, map, concept });

/** What a task changed in one file of the list, line by line. The answer holds the file's own text: keep it in memory alone. */
export const startedWorkFile = (repositoryPath: string, task: string, path: string) => call('started_work_file', { repositoryPath, task, path });

/** What two worktrees each changed in one file. The answer holds the file's own text: keep it in memory alone. */
export const worktreeFileCompare = (repositoryPath: string, here: string, there: string, path: string) => call('worktree_file_compare', { repositoryPath, here, there, path });

/** What the new tasks of the project start with now, and what they can start with. */
export const newTaskSettings = (repositoryPath: string) => call('new_task_settings', { repositoryPath });

/** Which of the open projects that are named hold a kept value for new tasks, a damaged one included. None while the whole file is damaged. */
export const projectsWithNewTaskSettings = (repositoryPaths: string[]) => call('new_task_settings_projects', { repositoryPaths });

/**
 * Keeps one setting for the new tasks of the project: `automatic`, `null` or `beside` puts Atlas's own way back.
 * While the file is `damaged` each is refused; `startNewTaskSettingsOver` clears that. The answer's `undo` id, sent as the setting `undo`, brings back what stood before.
 */
export const keepNewTaskSetting = (repositoryPath: string, setting: NewTaskSetting) =>
  offerAndPress('new_task_setting_keep', { repositoryPath, setting });

/**
 * Moves the damaged file with the settings of every project aside, so that they can be kept again. `isSetAside`
 * is false where it was not damaged, and then nothing changed.
 */
export const startNewTaskSettingsOver = () => offerAndPress('new_task_settings_start_over', {});

/** The versions of the project's rules that are saved, and how its folder stands beside them. */
export const savedRuleVersions = (repositoryPath: string) => call('rule_versions', { repositoryPath });

/** Saves the rules that stand in the project's folder; `number` is an earlier version where that says the same. */
export const saveRuleVersion = (repositoryPath: string) => offerAndPress('rule_version_save', { repositoryPath });

/** Which rules the next tasks of the model read. A task that is there keeps what it was started with. */
export const setUsualRules = (repositoryPath: string, model: string, usual: UsualRules) =>
  offerAndPress('rule_version_use', { repositoryPath, model, usual });

export const deleteRuleVersion = (repositoryPath: string, number: number) => offerAndPress('rule_version_delete', { repositoryPath, number });

/** Opens the system's folder picker for where new worktrees go. It keeps nothing. Null when the person chose nothing. */
export const pickNewTaskPlace = (repositoryPath: string, dialogTitle: string): Promise<Told<PickedPlace> | null> =>
  command('new_task_place_pick', { repositoryPath, dialogTitle });

/** Shows the file that holds the settings of new tasks. False where there is none yet, and outside the app. */
export async function showNewTaskSettingsFile(): Promise<boolean> {
  const invoke = nativeInvoke();
  return invoke ? invoke<boolean>('new_task_settings_show_file', {}) : false;
}
