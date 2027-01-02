import { describe, expect, it } from 'vitest';

import { textOfAddress } from '@/shared/lib/navigation/app-address';

import { cutOffAddress, cutOffWhere, forYouRowAddress } from './for-you-row-address';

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

  it('opens the ticket a cut-off change names, and the list where its line names only the folder', () => {
    const cutOff = (act: string, on: string | null, inCodeFolder = true) =>
      cutOffAddress({ kind: 'cutOff', cutOff: { id: 'l', n: 1, act, atMs: 0, on, isOfANewerAtlas: false, inOpenFolder: false, inCodeFolder } } as unknown as Parameters<typeof cutOffAddress>[0]);
    expect(textOfAddress(cutOff('ticket_remove', 'T-12')!)).toBe('/tickets/?ticket=T-12');
    expect(textOfAddress(cutOff('ticket_remove', 'not a number')!)).toBe('/tickets/');
    expect(textOfAddress(cutOff('ticket_settle', 'T-12')!), 'a folder may be called so').toBe('/tickets/');
    expect(cutOff('ticket_remove', 'T-12', false)).toBeNull();
  });

  it.each(['main_forward', 'branches_delete', 'branches_restore'])('opens Git from a cut-off %s only where its repository is the one around the open folder', (act) => {
    const cutOff = (inOpenFolder: boolean) =>
      cutOffAddress({ kind: 'cutOff', cutOff: { id: 'l', n: 1, act, atMs: 0, on: null, isOfANewerAtlas: false, inOpenFolder, inCodeFolder: !inOpenFolder } } as unknown as Parameters<typeof cutOffAddress>[0]);
    expect(textOfAddress(cutOff(true)!)).toBe('/git/');
    expect(cutOff(false)).toBeNull();
  });

  it('tells a cut-off change of the list of Git accounts in its own words, since it was made in no repository', () => {
    const cutOff = { id: 'l', n: 1, act: 'git_account_save', atMs: 0, on: 'Work', isOfANewerAtlas: false, inOpenFolder: null, inCodeFolder: null } as unknown as Parameters<typeof cutOffWhere>[0];
    expect(cutOffWhere(cutOff)).toEqual({ screen: null, place: 'here' });
  });

  it("opens GitHub's place in Git from a cut-off switch for asking GitHub", () => {
    const cutOff = { id: 'l', n: 0, act: 'git_github_follow_set', atMs: 0, on: 'shop', isOfANewerAtlas: false, inOpenFolder: true, inCodeFolder: true };
    expect(textOfAddress(cutOffAddress({ kind: 'cutOff', cutOff } as unknown as Parameters<typeof cutOffAddress>[0])!)).toBe('/git/?tab=github');
  });
});
