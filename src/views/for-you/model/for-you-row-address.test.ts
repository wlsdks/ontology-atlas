import { describe, expect, it } from 'vitest';

import { textOfAddress } from '@/shared/lib/navigation/app-address';

import { forYouRowAddress } from './for-you-row-address';

describe('forYouRowAddress', () => {
  it('opens Unknowns on the question itself, and Unknowns alone when the line is not known', () => {
    const question = { kind: 'question', slug: 'capabilities/catalog', line: 8, statement: 'Cached per region?', name: null, domain: null, document: null } as const;
    expect(textOfAddress(forYouRowAddress(question))).toBe('/changes/?view=unverified&line=capabilities%2Fcatalog%3A8');
    expect(textOfAddress(forYouRowAddress({ ...question, line: null }))).toBe('/changes/?view=unverified');
  });

  it('opens Work from a waiting session, on the task itself where Atlas started it', () => {
    const session = { kind: 'session', worktreeId: 'feat-a', worktree: 'feat-a', task: null, branch: null, path: null, state: 'approval', firstSeenMs: 0 } as const;
    expect(textOfAddress(forYouRowAddress(session))).toBe('/work-status/');
    expect(textOfAddress(forYouRowAddress({ ...session, task: { id: 'task-1', name: 'Refund mail' } }))).toBe('/work-status/?task=task-1');
  });
});
