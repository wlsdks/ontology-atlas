import { describe, expect, it } from 'vitest';

import type { AccountRow, SignIn, SignInSeen } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { signedInAtWork, twoAccounts, workAccount } from '@/shared/lib/agent-accounts/agent-accounts.fixture';

import { accountsOf, signInOf, usageOf, type Answer } from './account-state';

const NOW = Date.UTC(2026, 11, 25, 5, 40);
const seen = (signIn: SignIn, before: string | null = null) => ({ ...signedInAtWork, signIn, before }) as SignInSeen;
const rows = twoAccounts.accounts;
const states = (answers: Record<string, Answer>, list: readonly AccountRow[] = rows) => accountsOf(list, answers, NOW);

describe('who is signed in', () => {
  it.each<[Answer | undefined, object]>([
    [undefined, { is: 'asking', address: 'a@x', late: false }],
    ['late', { is: 'asking', address: 'a@x', late: true }],
    ['failed', { is: 'notRead', address: 'a@x' }],
    [seen({ is: 'signedIn', address: 'b@x' }), { is: 'signedIn', address: 'b@x' }],
    [seen({ is: 'signedIn', address: 'b@x' }, 'a@x'), { is: 'switched', address: 'b@x', before: 'a@x' }],
    [seen({ is: 'signedOut' }), { is: 'signedOut' }],
    [seen({ is: 'notAsked' }), { is: 'tooOld', address: 'a@x' }],
    [seen({ is: 'unclear' }), { is: 'notRead', address: 'a@x' }],
    [seen({ is: 'shellDecides', address: null }), { is: 'shellDecides' }],
    [{ is: 'noShell', before: null, sameAs: null }, { is: 'noShell', address: 'a@x' }],
    [{ is: 'refused', why: { is: 'folderGone' } }, { is: 'folderGone' }],
    [{ is: 'refused', why: { is: 'notListed' } }, { is: 'notRead', address: 'a@x' }],
  ])('%j', (answer, state) => expect(signInOf(answer, 'a@x')).toEqual(state));
});

describe('which account a press may choose', () => {
  const canOpen = (answers: Record<string, Answer>, list?: readonly AccountRow[]) => states(answers, list).accounts.map((account) => account.canOpenNewTasks);

  it('any of them, but not one whose folder is gone', () => {
    expect(canOpen({ computer: signedInAtWork, [workAccount]: signedInAtWork })).toEqual([true, true]);
    expect(canOpen({}, [rows[0]!, { ...rows[1]!, folderIsThere: false }])).toEqual([true, false]);
  });

  it('a listed one also where the shell names the terminal\'s account, but not where a script names its own', () => {
    const shell = seen({ is: 'shellDecides', address: null });
    expect(canOpen({ computer: shell, [workAccount]: signedInAtWork })).toEqual([true, true]);
    expect(canOpen({ computer: signedInAtWork, [workAccount]: shell })).toEqual([true, false]);
  });

  it('holds what the shell decided last until it is asked again, without an address or usage', () => {
    const list = [{ ...rows[0]!, shellDecides: true, address: null }, rows[1]!];
    expect(states({}, list).accounts[0]).toMatchObject({ signIn: { is: 'shellDecides' }, usage: null });
    expect(canOpen({}, list)).toEqual([true, true]);
    expect(states({ computer: signedInAtWork }, list).accounts[0]!.signIn).toMatchObject({ is: 'signedIn' });
  });

  it('none where one key runs them all, which is said once', () => {
    const key = seen({ is: 'key', name: 'ANTHROPIC_API_KEY' });
    const all = states({ computer: key, [workAccount]: key });
    expect(all.keyOfAll).toBe('ANTHROPIC_API_KEY');
    expect(all.accounts.map((account) => account.canOpenNewTasks)).toEqual([false, false]);
    expect(states({ computer: key, [workAccount]: signedInAtWork }).keyOfAll).toBeNull();
    expect(states({ computer: key }).keyOfAll, 'the other has not answered').toBeNull();
    expect(states({ computer: key }, [rows[0]!]).keyOfAll, 'one account says it on its own line').toBeNull();
  });
});

describe('usage', () => {
  const limit = (percent: number, inMs: number) => ({ percent, resetsAt: NOW + inMs });

  it('keeps the windows that run, each with its level', () => {
    expect(usageOf({ is: 'figures', fiveHour: limit(96.4, 1), weekly: limit(71, 1), readAt: NOW }, NOW)).toMatchObject({
      limits: [{ window: 'fiveHour', percent: 96, level: 'warning' }, { window: 'weekly', percent: 71, level: 'notice' }],
      isOld: false,
    });
  });

  it('drops a window that started anew, and has none to show after both did', () => {
    expect(usageOf({ is: 'figures', fiveHour: limit(43, 0), weekly: limit(12, 1), readAt: NOW }, NOW)).toMatchObject({ limits: [{ window: 'weekly' }] });
    expect(usageOf({ is: 'figures', fiveHour: limit(43, 0), weekly: null, readAt: NOW }, NOW)).toEqual({ is: 'afterAnswer' });
  });

  it('is old an hour after it was read', () => {
    const read = (ago: number) => usageOf({ is: 'figures', fiveHour: null, weekly: limit(1, 1), readAt: NOW - ago }, NOW);
    expect(read(3_600_000)).toMatchObject({ isOld: false });
    expect(read(3_600_001)).toMatchObject({ isOld: true });
  });
});
