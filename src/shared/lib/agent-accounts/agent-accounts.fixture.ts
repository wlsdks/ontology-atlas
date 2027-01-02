import { vi } from 'vitest';

import type { AccountList, AccountTold, AgentAccountsLink, SignInSeen } from './agent-accounts-link';

export const signedInAtWork: SignInSeen = {
  is: 'program',
  path: '/Users/sam/.local/bin/claude',
  version: '2.1.358',
  signIn: { is: 'signedIn', address: 'sam@work.example' },
  before: null,
  sameAs: null,
};

export const workAccount = '6d0c2f1a-7f34-4a43-9a55-0b8f3c1e2d70';

/** The terminal's own account and one more, which the project asked about has for its own. */
export const twoAccounts: AccountList = {
  accounts: [
    {
      id: 'computer',
      name: null,
      folder: null,
      address: 'sam@home.example',
      shellDecides: false,
      isSignedOut: false,
      folderIsThere: true,
      opensNewTasks: true,
      usedIn: [],
      usage: { is: 'afterAnswer' },
      lastTold: null,
    },
    {
      id: workAccount,
      name: 'Work',
      folder: '/Users/sam/.claude-work',
      address: 'sam@work.example',
      shellDecides: false,
      isSignedOut: false,
      folderIsThere: true,
      opensNewTasks: false,
      usedIn: ['/code/shop'],
      usage: {
        is: 'figures',
        fiveHour: { percent: 43, resetsAt: Date.UTC(2026, 11, 25, 8, 40) },
        weekly: { percent: 12, resetsAt: Date.UTC(2026, 11, 28, 0, 0) },
        readAt: Date.UTC(2026, 11, 25, 5, 20),
      },
      lastTold: null,
    },
  ],
  chosen: { is: 'account', id: workAccount, isOwn: true },
};

const done: AccountTold<null> = { is: 'done', value: null };

/** Answers as Rust does for `twoAccounts`; a test gives the calls it is about their own answer. */
export function scriptedAgentAccounts(calls: Partial<AgentAccountsLink> = {}) {
  return {
    whoIsSignedIn: vi.fn<AgentAccountsLink['whoIsSignedIn']>(async () => signedInAtWork),
    list: vi.fn<AgentAccountsLink['list']>(async () => ({ is: 'done', value: twoAccounts })),
    find: vi.fn<AgentAccountsLink['find']>(async () => ({ is: 'done', value: [] })),
    chooseFolder: vi.fn<AgentAccountsLink['chooseFolder']>(async () => null),
    add: vi.fn<AgentAccountsLink['add']>(async (found) => ({ is: 'done', value: found })),
    rename: vi.fn<AgentAccountsLink['rename']>(async () => done),
    accept: vi.fn<AgentAccountsLink['accept']>(async () => done),
    openNewTasksOn: vi.fn<AgentAccountsLink['openNewTasksOn']>(async () => done),
    useInProject: vi.fn<AgentAccountsLink['useInProject']>(async () => done),
    takeOff: vi.fn<AgentAccountsLink['takeOff']>(async () => done),
    putBack: vi.fn<AgentAccountsLink['putBack']>(async () => done),
    repick: vi.fn<AgentAccountsLink['repick']>(async () => done),
    showFolder: vi.fn<AgentAccountsLink['showFolder']>(async () => done),
    ...calls,
  };
}
