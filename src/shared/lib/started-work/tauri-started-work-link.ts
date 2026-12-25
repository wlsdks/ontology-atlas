import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import type { StartedWorkLink, StartedWorkRefusal } from './started-work-link';

const elsewhere: { is: 'refused'; why: StartedWorkRefusal } = {
  is: 'refused',
  why: { is: 'notSupportedHere' },
};

/** Calls one command of `src-tauri/src/app_shell/started_work.rs`. */
async function call<T>(command: string, args: Record<string, unknown> = {}): Promise<T | typeof elsewhere> {
  const invoke = nativeInvoke();
  return invoke ? invoke<T>(command, args) : elsewhere;
}

export const startedWorkLink: StartedWorkLink = {
  preview: ({ repositoryPath, message, branch }) => call('started_work_preview', { repositoryPath, message, branch }),
  start: (box, { repositoryPath, message, branch, account }, { cols, rows }) =>
    call('started_work_start', { task: box, repositoryPath, message, branch, account, cols, rows }),
  list: () => call('started_work_list'),
  lost: () => call('started_work_lost'),
  rename: (task, name) => call('started_work_rename', { task, name }),
  continueTask: (task, { cols, rows }) => call('started_work_continue', { task, cols, rows }),
  openTerminal: (task, { cols, rows }) => call('started_work_open_terminal', { task, cols, rows }),
  end: (task) => call('started_work_end', { task }),
  repickAccount: (task, dialogTitle) => call('started_work_repick_account', { task, dialogTitle }),
  setAside: (task) => call('started_work_set_aside', { task }),
  putBack: (task) => call('started_work_put_back', { task }),
  takeOff: (task) => call('started_work_take_off', { task }),
};
