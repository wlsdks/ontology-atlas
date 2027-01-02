import type { SavedRules } from '@/shared/contract/new-tasks';
import { vi } from 'vitest';

import type { StartedTask, StartedWorkLink, StartPreview } from './started-work-link';

export const plannedStart: Extract<StartPreview, { is: 'would' }> = {
  is: 'would',
  branch: 'fix-login',
  folder: '/code/shop-worktrees/fix-login',
  from: {
    name: 'origin/main',
    isRemote: true,
    commit: 'a'.repeat(40),
    committedAt: 1_798_000_000_000,
    fetchedAt: 1_798_000_060_000,
  },
  baseGone: null,
  settingsFile: 'read',
  unreadable: [],
  makes: 'branchAndWorktree',
  uncommitted: null,
  leftOut: 'ignoredFiles',
  reportRequest: 'At the end, say what you did.',
  agentMissing: false,
  problem: null,
};

export const startedTask: StartedTask = {
  id: '3f1c9d1e-0f55-4d3c-9a3b-0d6c5e0a7b11',
  program: 'claude',
  session: '9a5b6c0e-4a0b-4f0e-8d53-2f6a1f0c7e42',
  repository: '/code/shop',
  title: 'fix login',
  name: null,
  branch: plannedStart.branch,
  folder: plannedStart.folder,
  account: null,
  model: null,
  rules: null,
  commit: plannedStart.from.commit,
  baseGone: null,
  startedAt: 1_798_000_100_000,
  phase: { is: 'ready' },
  fromEarlierRun: null,
  place: { is: 'there' },
  tidied: null,
  isKept: true,
  leftBefore: [],
  setUp: null,
  cutOff: null,
  terminals: [{ id: 't1', kind: 'agent', isRunning: true, agent: { is: 'running' }, told: null }],
  otherConversation: null,
  isWithoutAgent: false,
  otherAgent: null,
  canContinue: false,
  holdsMessage: false,
  conversationNotFound: false,
  unsent: null,
};

/** Answers as Rust does for one started task; a test gives the calls it is about their own answer. */
export function scriptedStartedWork(calls: Partial<StartedWorkLink> = {}) {
  return {
    preview: vi.fn<StartedWorkLink['preview']>(async () => plannedStart),
    start: vi.fn<StartedWorkLink['start']>(async () => ({ is: 'started', task: startedTask })),
    list: vi.fn<StartedWorkLink['list']>(async () => ({ is: 'done', value: [startedTask] })),
    lost: vi.fn<StartedWorkLink['lost']>(async () => ({ is: 'done', value: [] })),
    rename: vi.fn<StartedWorkLink['rename']>(async () => ({ is: 'done', value: null })),
    continueTask: vi.fn<StartedWorkLink['continueTask']>(async () => ({ is: 'done', value: 't2' })),
    openTerminal: vi.fn<StartedWorkLink['openTerminal']>(async () => ({ is: 'done', value: 't2' })),
    end: vi.fn<StartedWorkLink['end']>(async () => ({ is: 'done', value: { is: 'over', stillRun: 0 } })),
    repickAccount: vi.fn<StartedWorkLink['repickAccount']>(async () => ({ is: 'done', value: null })),
    setAside: vi.fn<StartedWorkLink['setAside']>(async () => ({ is: 'done', value: null })),
    putBack: vi.fn<StartedWorkLink['putBack']>(async () => ({ is: 'done', value: null })),
    takeOff: vi.fn<StartedWorkLink['takeOff']>(async () => ({ is: 'done', value: null })),
    ...calls,
  };
}

/** Two versions of a project's rules, the second of them the usual one of Opus. */
export const twoVersions: SavedRules = {
  versions: [
    { number: 2, savedAtMs: 1_798_000_000_000, canBeRead: true, usualOf: ['opus'], answeredFor: ['opus'], inUseBy: null },
    { number: 1, savedAtMs: 1_797_900_000_000, canBeRead: true, usualOf: [], answeredFor: [], inUseBy: null },
  ],
  next: 3,
  folder: { kind: 'new' },
  canBeUsedHere: true,
};
