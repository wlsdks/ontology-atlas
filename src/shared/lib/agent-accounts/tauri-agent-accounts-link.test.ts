import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ invoke: vi.fn(), tauri: true }));

vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, isTauri: () => native.tauri }));

import { signedInAtWork, workAccount } from './agent-accounts.fixture';
import { agentAccountsLink } from './tauri-agent-accounts-link';

describe('agentAccountsLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    native.tauri = true;
  });

  it('gives each command what it takes and hands its answer on', async () => {
    native.invoke.mockResolvedValueOnce(signedInAtWork);
    await expect(agentAccountsLink.whoIsSignedIn('claude', workAccount)).resolves.toBe(signedInAtWork);
    const link = agentAccountsLink;
    await link.whoIsSignedIn('codex', undefined, { afresh: true, pressed: true });
    await link.list('/code/shop');
    await link.find();
    await link.chooseFolder('Choose');
    await link.add(workAccount, 'sam@work.example');
    await link.rename(workAccount, 'Work');
    await link.accept('computer', 'sam@work.example');
    await link.openNewTasksOn('computer');
    await link.useInProject(workAccount, '/code/shop');
    await link.takeOff(workAccount);
    await link.putBack(workAccount);
    await link.repick(workAccount, 'Choose');
    await link.showFolder(workAccount);
    const account = workAccount;
    expect(native.invoke.mock.calls).toEqual([
      ['agent_sign_in', { tool: 'claude', account }],
      ['agent_sign_in', { tool: 'codex', afresh: true, pressed: true }],
      ['agent_accounts_list', { repositoryPath: '/code/shop' }],
      ['agent_accounts_find', {}],
      ['agent_accounts_choose_folder', { dialogTitle: 'Choose' }],
      ['agent_accounts_add', { found: account, shown: 'sam@work.example' }],
      ['agent_accounts_rename', { account, name: 'Work' }],
      ['agent_accounts_accept', { account: 'computer', shown: 'sam@work.example' }],
      ['agent_accounts_open_new_tasks_on', { account: 'computer' }],
      ['agent_accounts_use_in_project', { account, repositoryPath: '/code/shop' }],
      ['agent_accounts_take_off', { account }],
      ['agent_accounts_put_back', { account }],
      ['agent_accounts_repick', { account, dialogTitle: 'Choose' }],
      ['agent_accounts_show_folder', { account }],
    ]);
  });

  it('answers outside the app that nobody can be asked here', async () => {
    native.tauri = false;
    const refused = { is: 'refused', why: { is: 'notSupportedHere' } };
    await expect(agentAccountsLink.whoIsSignedIn('codex')).resolves.toEqual(refused);
    await expect(agentAccountsLink.list()).resolves.toEqual(refused);
    expect(native.invoke).not.toHaveBeenCalled();
  });
});
