import type { AgentChangesOutput, ChangedByRequest, FileOfRequest, Line, Shows } from '@/shared/contract/agent-changes';

/** Example data: no folder, name or text of a real person's computer. */
export const SHOP = '/work/shop';

export const fileOf = (path: string, of: Partial<FileOfRequest> = {}): FileOfRequest => ({ path, how: 'changed', isTakenBack: false, isKept: true, ...of });

export const NONE_LEFT_OUT: ChangedByRequest['notToldApart'] = { files: [], unsure: [], alsoWritten: [], wasThere: [], notSeen: 0, secretNames: 0, fromGit: 0 };

export const requestOf = (id: string, of: Partial<ChangedByRequest> = {}): ChangedByRequest => ({
  id,
  askedAt: '2026-12-31T01:20:00.000Z',
  lastWorkedAt: '2026-12-31T01:24:00.000Z',
  agent: 'claude',
  task: 'task-1',
  taskTitle: 'Show the price with tax',
  ticket: { number: 'T-12', title: 'Prices with tax' },
  branch: 'feat/tax',
  folder: '/work/shop-tax',
  files: [fileOf('src/price.ts')],
  notToldApart: NONE_LEFT_OUT,
  ...of,
});

export const changesOf = (requests: ChangedByRequest[], takenBack: AgentChangesOutput['takenBack'] = []): AgentChangesOutput => ({ requests, takenBack });

const lineOf = (change: Line['change'], text: string, before: number | null, after: number | null): Line => ({ change, text, before, after, cut: null, end: 'lf' });

/** One line that takes the place of another. */
export const linesOf = (was: string, is: string): Shows => ({
  kind: 'rows',
  rows: [
    { kind: 'line', line: lineOf('same', 'const net = 100;', 1, 1) },
    { kind: 'line', line: lineOf('removed', was, 2, null) },
    { kind: 'line', line: lineOf('added', is, null, 2) },
  ],
  added: 1,
  removed: 1,
  encoding: 'utf8',
});
