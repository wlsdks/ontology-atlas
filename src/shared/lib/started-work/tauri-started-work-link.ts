import { call } from '@/shared/lib/atlas-client/call';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import type { StartedWorkLink, StartedWorkRefusal } from './started-work-link';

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
  preview: ({ repositoryPath, message, branch }) => command('started_work_preview', { repositoryPath, message, branch }),
  start: (box, { repositoryPath, message, branch }, { cols, rows }) =>
    command('started_work_start', { task: box, repositoryPath, message, branch, cols, rows }),
  list: () => command('started_work_list'),
  continueTask: (task, { cols, rows }) => command('started_work_continue', { task, cols, rows }),
  openTerminal: (task, { cols, rows }) => command('started_work_open_terminal', { task, cols, rows }),
  end: (task) => command('started_work_end', { task }),
  rename: (task, name) => command('started_work_rename', { task, name }),
  takeOff: (task) => command('started_work_take_off', { task }),
  changes: (repositoryPath, map) => call('started_work_changes', { repositoryPath, map }),
};
