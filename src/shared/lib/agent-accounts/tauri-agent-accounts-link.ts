import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import type { AccountRefusal, AgentAccountsLink } from './agent-accounts-link';

const elsewhere: { is: 'refused'; why: AccountRefusal } = {
  is: 'refused',
  why: { is: 'notSupportedHere' },
};

/** Calls one command of `src-tauri/src/app_shell/agent_accounts.rs`. */
async function call<T>(command: string, args: Record<string, unknown> = {}): Promise<T | typeof elsewhere> {
  const invoke = nativeInvoke();
  return invoke ? invoke<T>(command, args) : elsewhere;
}

export const agentAccountsLink: AgentAccountsLink = {
  whoIsSignedIn: (tool, account, how) => call('agent_sign_in', { tool, account, afresh: how?.afresh, pressed: how?.pressed }),
  list: (repositoryPath) => call('agent_accounts_list', { repositoryPath }),
  find: () => call('agent_accounts_find'),
  chooseFolder: (dialogTitle) => call('agent_accounts_choose_folder', { dialogTitle }),
  add: (found, shown) => call('agent_accounts_add', { found, shown }),
  rename: (account, name) => call('agent_accounts_rename', { account, name }),
  accept: (account, shown) => call('agent_accounts_accept', { account, shown }),
  openNewTasksOn: (account) => call('agent_accounts_open_new_tasks_on', { account }),
  useInProject: (account, repositoryPath) => call('agent_accounts_use_in_project', { account, repositoryPath }),
  takeOff: (account) => call('agent_accounts_take_off', { account }),
  putBack: (account) => call('agent_accounts_put_back', { account }),
  repick: (account, dialogTitle) => call('agent_accounts_repick', { account, dialogTitle }),
  showFolder: (account) => call('agent_accounts_show_folder', { account }),
};
