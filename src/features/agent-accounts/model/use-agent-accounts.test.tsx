import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AccountRow, AccountTold, FoundFolder, SignInSeen } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { scriptedAgentAccounts, signedInAtWork, twoAccounts, workAccount } from '@/shared/lib/agent-accounts/agent-accounts.fixture';
import { announceAgentRuntimesChanged, onAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';

import { useAccountSearch } from './use-account-search';
import { useAgentAccounts } from './use-agent-accounts';

const link = vi.hoisted(() => ({ now: null as unknown as ReturnType<typeof scriptedAgentAccounts> }));
vi.mock('@/shared/lib/agent-accounts/tauri-agent-accounts-link', () => ({
  agentAccountsLink: new Proxy({}, { get: (_, call: string) => link.now[call as keyof typeof link.now] }),
}));

const settle = () => act(async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); });

/** A tool that answers when the test says so, and remembers who was asked. */
function heldTool() {
  const asked: { id: string; answer: (seen: SignInSeen | null) => Promise<void> }[] = [];
  const whoIsSignedIn = (tool: string, id?: string, _how?: { afresh?: boolean }) =>
    new Promise<SignInSeen | null>((resolve) => {
      asked.push({ id: id ?? tool, answer: async (seen) => { resolve(seen); await settle(); } });
    });
  return { asked, whoIsSignedIn };
}

async function show(options?: Parameters<typeof useAgentAccounts>[0]) {
  const view = renderHook(() => useAgentAccounts(options));
  await settle();
  return view;
}
type Shown = Awaited<ReturnType<typeof show>>;
const accounts = ({ result }: Shown) => {
  const list = result.current!.list;
  if (list.is !== 'read') throw new Error(list.is);
  return list.accounts;
};
const pass = async (minutes: number) => {
  for (let minute = 0; minute < minutes; minute += 1) {
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    await settle();
  }
};
const press = async (what: () => void) => {
  act(what);
  await settle();
};

beforeEach(() => {
  link.now = scriptedAgentAccounts();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('asking', () => {
  it('draws the list before anyone answers, then asks from the top, one at a time, and Codex last', async () => {
    const tool = heldTool();
    link.now = scriptedAgentAccounts(tool);
    const view = await show({ codex: true });
    expect(accounts(view).map((account) => account.signIn)).toEqual([
      { is: 'asking', address: 'sam@home.example', late: false },
      { is: 'asking', address: 'sam@work.example', late: false },
    ]);
    expect(tool.asked.map(({ id }) => id)).toEqual(['computer']);
    await tool.asked[0]!.answer(signedInAtWork);
    expect(view.result.current!.program).toEqual({ path: signedInAtWork.is === 'program' ? signedInAtWork.path : null, version: '2.1.358' });
    expect(tool.asked.map(({ id }) => id)).toEqual(['computer', workAccount]);
    await tool.asked[1]!.answer(signedInAtWork);
    expect(tool.asked.map(({ id }) => id)).toEqual(['computer', workAccount, 'codex']);
  });

  it('goes on past one that is late, and comes back to it', async () => {
    vi.useFakeTimers();
    const tool = heldTool();
    link.now = scriptedAgentAccounts(tool);
    const view = await show();
    await tool.asked[0]!.answer(null);
    expect(accounts(view)[0]!.signIn).toMatchObject({ is: 'asking', late: true });
    await tool.asked[1]!.answer(signedInAtWork);
    expect(tool.asked).toHaveLength(2);
    await act(async () => vi.advanceTimersByTime(1_000));
    expect(tool.asked[2]!.id).toBe('computer');
    await tool.asked[2]!.answer(signedInAtWork);
    expect(accounts(view)[0]!.signIn).toEqual({ is: 'signedIn', address: 'sam@work.example' });
  });

  it('does not ask an account whose folder is gone, and stops when the person leaves', async () => {
    const tool = heldTool();
    const [computer, work] = twoAccounts.accounts;
    link.now = scriptedAgentAccounts({ ...tool, list: async () => ({ is: 'done', value: { accounts: [{ ...work!, folderIsThere: false }, computer!], chosen: null } }) });
    const view = await show({ codex: true });
    expect(tool.asked.map(({ id }) => id)).toEqual(['computer']);
    expect(accounts(view)[0]!.signIn).toEqual({ is: 'folderGone' });
    view.unmount();
    await tool.asked[0]!.answer(signedInAtWork);
    expect(tool.asked, 'Codex would be next').toHaveLength(1);
  });

  it('keeps what it found while it asks again', async () => {
    const view = await show();
    const tool = heldTool();
    link.now = scriptedAgentAccounts(tool);
    act(() => announceAgentRuntimesChanged());
    await settle();
    expect(tool.asked).toHaveLength(1);
    expect(accounts(view)[0]!.signIn).toMatchObject({ is: 'signedIn' });
    await tool.asked[0]!.answer(null);
    expect(accounts(view)[0]!.signIn, 'a late second answer hides no first one').toMatchObject({ is: 'signedIn' });
  });

  it('asks past older answers once when the person checks, also when that look is cut short', async () => {
    vi.useFakeTimers();
    const tool = heldTool();
    const whoIsSignedIn = vi.fn(tool.whoIsSignedIn);
    link.now = scriptedAgentAccounts({ whoIsSignedIn });
    const view = await show();
    const freshOf = () => whoIsSignedIn.mock.calls.map(([, id, how]) => [id, how?.afresh]);
    await tool.asked[0]!.answer(signedInAtWork);
    await tool.asked[1]!.answer(signedInAtWork);
    expect(freshOf()).toEqual([['computer', false], [workAccount, false]]);
    whoIsSignedIn.mockClear();
    await press(() => announceAgentRuntimesChanged());
    await press(() => view.result.current!.lookAgain());
    expect(freshOf()).toEqual([['computer', true], ['computer', false]]);
    await tool.asked[3]!.answer(null);
    await tool.asked[4]!.answer(signedInAtWork);
    await act(async () => vi.advanceTimersByTime(1_000));
    expect(freshOf().slice(2)).toEqual([[workAccount, true], ['computer', false]]);
  });

  it('asks a signed-out account again by itself when the person comes back, and tells the chats once it is signed in', async () => {
    const signedOut = { ...signedInAtWork, signIn: { is: 'signedOut' } } as SignInSeen;
    let computers: SignInSeen | null = signedOut;
    const whoIsSignedIn = vi.fn(async (_tool: string, id?: string, _how?: { afresh?: boolean }) => (id === 'computer' ? computers : signedInAtWork));
    link.now = scriptedAgentAccounts({ whoIsSignedIn });
    const changed = vi.fn();
    const stop = onAgentRuntimesChanged(changed);
    const view = await show();
    const askedOfComputer = () => whoIsSignedIn.mock.calls.filter(([, id]) => id === 'computer').map(([, , how]) => how?.afresh);
    expect(askedOfComputer(), 'the first answer may be from before this visit').toEqual([false, true]);
    whoIsSignedIn.mockClear();
    const comeBack = () => press(() => { window.dispatchEvent(new Event('focus')); });
    computers = null;
    await comeBack();
    expect(accounts(view)[0]!.signIn, 'no answer yet hides nothing').toEqual({ is: 'signedOut' });
    computers = signedInAtWork;
    await comeBack();
    expect(accounts(view)[0]!.signIn).toEqual({ is: 'signedIn', address: 'sam@work.example' });
    expect(changed).toHaveBeenCalledOnce();
    whoIsSignedIn.mockClear();
    await comeBack();
    expect(askedOfComputer(), 'an answer of the last minute will do for who is signed in').toEqual([false]);
    expect(changed, 'the chats are told once').toHaveBeenCalledOnce();
    stop();
  });

  describe('where the shell had no claude a moment ago', () => {
    /** Rust shares each answer for a minute, so an older one still says what was so before. */
    function installing() {
      const now = { seen: { is: 'noProgram' } as SignInSeen };
      let shared = now.seen;
      const whoIsSignedIn = vi.fn(async (_tool: string, _id?: string, how?: { afresh?: boolean }) => {
        if (how?.afresh) shared = now.seen;
        return shared;
      });
      link.now = scriptedAgentAccounts({ whoIsSignedIn });
      return now;
    }
    const shown = (view: Shown) => accounts(view).map(({ signIn }) => signIn.is);

    it('finds it on the press of Find agents again', async () => {
      const computer = installing();
      const view = await show();
      expect(shown(view)).toEqual(['noProgram', 'noProgram']);
      computer.seen = signedInAtWork;
      await press(() => announceAgentRuntimesChanged());
      expect(shown(view)).toEqual(['signedIn', 'signedIn']);
    });

    it('finds it when the page opens, and when the person comes back', async () => {
      const computer = installing();
      computer.seen = signedInAtWork;
      const view = await show();
      expect(shown(view)).toEqual(['signedIn', 'signedIn']);
      view.unmount();

      const installed = installing();
      const back = await show();
      installed.seen = signedInAtWork;
      await press(() => { window.dispatchEvent(new Event('focus')); });
      expect(shown(back)).toEqual(['signedIn', 'signedIn']);
    });
  });

  it('checks one account alone on a press, says so for as long as can be read, and keeps what is known of it', async () => {
    vi.useFakeTimers();
    const view = await show({ codex: true });
    const tool = heldTool();
    link.now = scriptedAgentAccounts(tool);
    await press(() => view.result.current!.askAgain(workAccount));
    expect(tool.asked.map(({ id }) => id)).toEqual([workAccount]);
    const isChecked = () => [...view.result.current!.checking];
    expect(isChecked()).toEqual([workAccount]);
    expect(accounts(view)[1]!.signIn).toMatchObject({ is: 'signedIn', address: 'sam@work.example' });
    await tool.asked[0]!.answer(signedInAtWork);
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(isChecked(), 'an answer that comes at once is not seen').toEqual([workAccount]);
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(isChecked()).toEqual([]);
    await press(() => { window.dispatchEvent(new Event('focus')); });
    expect(isChecked(), 'nobody pressed').toEqual([]);
    await press(() => view.result.current!.askAgain('codex'));
    expect(tool.asked.at(-1)!.id).toBe('codex');
  });

  it('tells the chats when a pressed check finds the person signed in', async () => {
    const seen = { now: { ...signedInAtWork, signIn: { is: 'signedOut' } } as SignInSeen };
    link.now = scriptedAgentAccounts({ whoIsSignedIn: vi.fn(async () => seen.now) });
    const view = await show();
    const changed = vi.fn();
    const stop = onAgentRuntimesChanged(changed);
    seen.now = signedInAtWork;
    await press(() => view.result.current!.askAgain('computer'));
    expect(changed).toHaveBeenCalledOnce();
    stop();
  });

  it('says that the list is lost, never that there are no accounts', async () => {
    link.now = scriptedAgentAccounts({ list: async () => ({ is: 'refused', why: { is: 'listLost', why: 'damaged' } }) });
    expect((await show()).result.current!.list).toEqual({ is: 'lost', why: { is: 'listLost', why: 'damaged' } });
    link.now = scriptedAgentAccounts({ list: () => Promise.reject(new Error('gone')) });
    expect((await show()).result.current!.list).toMatchObject({ is: 'lost' });
  });

  it('is nothing where Work opens no terminals, and asks nobody there', async () => {
    link.now = scriptedAgentAccounts({ list: async () => ({ is: 'refused', why: { is: 'notSupportedHere' } }) });
    expect((await show({ codex: true })).result.current).toBeNull();
    expect(link.now.whoIsSignedIn).not.toHaveBeenCalled();
  });

  it('reads the figures anew each minute, and asks no tool once an answer is of this visit', async () => {
    vi.useFakeTimers();
    await show();
    vi.mocked(link.now.list).mockClear();
    vi.mocked(link.now.whoIsSignedIn).mockClear();
    await pass(1);
    expect(link.now.list).toHaveBeenCalledOnce();
    expect(vi.mocked(link.now.whoIsSignedIn).mock.calls.map(([, id, how]) => [id, how?.afresh]), 'the first may have been from before it').toEqual([['computer', true], [workAccount, true]]);
    await pass(5);
    expect(link.now.whoIsSignedIn).toHaveBeenCalledTimes(2);
  });

  describe('where somebody else signs in while the page stays open', () => {
    const [home, work] = twoAccounts.accounts as [AccountRow, AccountRow];
    const kims = { ...signedInAtWork, signIn: { is: 'signedIn', address: 'kim@else.example' }, before: 'sam@work.example' } as SignInSeen;
    /** The app as far as the page sees it: an answer is shared for a minute, and the figures are whose the last answers were. */
    function computer() {
      const now = { who: signedInAtWork, usage: work.usage };
      let shared = { seen: signedInAtWork, at: -Infinity };
      const whoIsSignedIn = vi.fn(async (_tool: string, id?: string, how?: { afresh?: boolean }) => {
        if (id !== workAccount) return signedInAtWork;
        if (how?.afresh || Date.now() - shared.at >= 60_000) shared = { seen: now.who, at: Date.now() };
        return shared.seen;
      });
      const list = async () => ({ is: 'done' as const, value: { accounts: [home, { ...work, usage: now.usage }], chosen: null } });
      link.now = scriptedAgentAccounts({ whoIsSignedIn, list });
      const figures = (percent: number) => { now.usage = { is: 'figures', fiveHour: { percent, resetsAt: Date.now() + 9_000_000 }, weekly: null, readAt: Date.now() }; };
      return { now, figures, whoIsSignedIn };
    }
    const workRow = (view: Shown) => {
      const { signIn, usage } = accounts(view)[1]!;
      return [signIn.is, usage?.is === 'figures' ? usage.limits[0]?.percent : null];
    };
    beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 6, 0) }); });

    it('says so when the person comes back, also within the minute of the last answer', async () => {
      const app = computer();
      const view = await show();
      await pass(10);
      app.now.who = kims;
      await press(() => { window.dispatchEvent(new Event('focus')); });
      expect(accounts(view)[1]!.signIn).toEqual({ is: 'switched', address: 'kim@else.example', before: 'sam@work.example' });

      app.now.who = signedInAtWork;
      await press(() => view.result.current!.askAgain(workAccount));
      app.now.who = kims;
      const comeBackAfter = async (ms: number) => {
        await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
        await press(() => { window.dispatchEvent(new Event('focus')); });
      };
      await comeBackAfter(5_000);
      expect(accounts(view)[1]!.signIn.is, 'nobody signs in within a few seconds, so the answer is shared').toBe('signedIn');
      await comeBackAfter(6_000);
      expect(accounts(view)[1]!.signIn.is).toBe('switched');
    });

    it('asks before it shows new figures, and never draws them under the name of before', async () => {
      const app = computer();
      const view = await show();
      await pass(10);
      const drawn: unknown[] = [];
      app.figures(50);
      await pass(1);
      expect(workRow(view), 'the same person').toEqual(['signedIn', 50]);
      app.now.who = kims;
      app.figures(91);
      const { whoIsSignedIn } = app;
      let answer!: (seen: SignInSeen) => void;
      whoIsSignedIn.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
      await pass(1);
      drawn.push(workRow(view));
      answer(kims);
      await settle();
      drawn.push(workRow(view)[0]);
      expect(drawn).toEqual([['signedIn', 50], 'switched']);
    });

    it('takes the figures of before away together with the name of before', async () => {
      const app = computer();
      const view = await show();
      await pass(10);
      app.now.who = kims;
      // As Rust has it: once another was named, no figures are given until the person said which it is.
      app.whoIsSignedIn.mockImplementation(async (_tool, id) => {
        if (id !== workAccount) return signedInAtWork;
        app.now.usage = { is: 'afterAnswer' };
        return kims;
      });
      const before = workRow(view);
      expect(before).toEqual(['signedIn', expect.any(Number)]);
      await press(() => { window.dispatchEvent(new Event('focus')); });
      expect(workRow(view)).toEqual(['switched', null]);
    });

    it('says that a person asked only where one pressed', async () => {
      const app = computer();
      const view = await show();
      await pass(2);
      await press(() => { window.dispatchEvent(new Event('focus')); });
      app.figures(50);
      await pass(1);
      const pressed = () => app.whoIsSignedIn.mock.calls.filter(([, , how]) => (how as { pressed?: boolean } | undefined)?.pressed).length;
      expect(app.whoIsSignedIn.mock.calls.length, 'the page asked by itself').toBeGreaterThan(4);
      expect(pressed()).toBe(0);
      await press(() => view.result.current!.askAgain(workAccount));
      expect(pressed()).toBe(1);
    });

    it('asks nobody while the window is hidden', async () => {
      const app = computer();
      await show();
      await pass(10);
      const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      app.whoIsSignedIn.mockClear();
      app.figures(60);
      await press(() => { window.dispatchEvent(new Event('focus')); });
      await pass(10);
      expect(app.whoIsSignedIn).not.toHaveBeenCalled();
      seen.mockReturnValue('visible');
      await press(() => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(app.whoIsSignedIn).toHaveBeenCalled();
      seen.mockRestore();
    });
  });
});

/** The list as Rust keeps it, so that what a press changed is read back. */
function keptList() {
  let rows = twoAccounts.accounts;
  const taken: typeof rows = [];
  const done: AccountTold<null> = { is: 'done', value: null };
  const change = (next: typeof rows) => { rows = next; return Promise.resolve(done); };
  return {
    list: vi.fn(async () => ({ is: 'done' as const, value: { accounts: rows, chosen: null } })),
    openNewTasksOn: vi.fn((id: string) => change(rows.map((row) => ({ ...row, opensNewTasks: row.id === id })))),
    rename: vi.fn((id: string, name: string) => change(rows.map((row) => (row.id === id ? { ...row, name } : row)))),
    takeOff: vi.fn((id: string) => { taken.push(...rows.filter((row) => row.id === id)); return change(rows.filter((row) => row.id !== id)); }),
    putBack: vi.fn(() => change([...rows, ...taken.splice(0)])),
  };
}

describe('changing', () => {
  it('chooses, renames, takes off and puts back, each read back from the list', async () => {
    link.now = scriptedAgentAccounts(keptList());
    const view = await show();
    await press(() => view.result.current!.choose(workAccount));
    expect(accounts(view).map((account) => account.opensNewTasks)).toEqual([false, true]);
    await press(() => view.result.current!.rename(workAccount, '  Studio '));
    expect(accounts(view)[1]!.name).toBe('Studio');
    await press(() => view.result.current!.takeOff(workAccount));
    expect(accounts(view)).toHaveLength(1);
    expect(view.result.current!.takenOff).toMatchObject({ account: { id: workAccount, name: 'Studio' }, at: 1 });
    await press(() => view.result.current!.putBack());
    expect(accounts(view)[1]!.name).toBe('Studio');
    expect(view.result.current!.takenOff).toBeNull();
  });

  it('says why nothing changed, until the next act', async () => {
    link.now = scriptedAgentAccounts({ takeOff: async () => ({ is: 'refused', why: { is: 'inUse', count: 2 } }), rename: () => Promise.reject(new Error('disk')) });
    const view = await show();
    await press(() => view.result.current!.takeOff(workAccount));
    expect(view.result.current!.refusal).toEqual({ act: 'takeOff', id: workAccount, why: { is: 'inUse', count: 2 } });
    expect(view.result.current!.takenOff).toBeNull();
    await press(() => view.result.current!.rename(workAccount, 'x'));
    expect(view.result.current!.refusal!.why).toEqual({ is: 'notKept', reason: 'disk' });
    await press(() => view.result.current!.choose('computer'));
    expect(view.result.current!.refusal).toBeNull();
  });

  it('takes the address the row shows, and where it changed since shows the new one', async () => {
    const switched = (address: string) => ({ ...signedInAtWork, signIn: { is: 'signedIn', address }, before: 'sam@home.example' }) as SignInSeen;
    let now = switched('kim@else.example');
    const accept = vi.fn(async (_id: string, shown: string): Promise<AccountTold<null>> => {
      if (now.is === 'program' && now.signIn.is === 'signedIn' && now.signIn.address !== shown) return { is: 'refused', why: { is: 'signInChanged', now: now.signIn.address } };
      return { is: 'done', value: null };
    });
    link.now = scriptedAgentAccounts({ whoIsSignedIn: async () => now, accept });
    const view = await show();
    now = switched('lee@else.example');
    await press(() => view.result.current!.accept('computer'));
    expect(view.result.current!.refusal).toMatchObject({ act: 'accept', why: { is: 'signInChanged' } });
    expect(accounts(view)[0]!.signIn).toMatchObject({ is: 'switched', address: 'lee@else.example' });
    await press(() => view.result.current!.accept('computer'));
    expect(view.result.current!.refusal).toBeNull();
    expect(accept.mock.calls).toEqual([['computer', 'kim@else.example'], ['computer', 'lee@else.example']]);
  });

  it('runs one act at a time, and a closed picker changes nothing', async () => {
    let close!: (told: null) => void;
    link.now = scriptedAgentAccounts({ repick: () => new Promise((resolve) => { close = resolve; }) });
    const view = await show();
    vi.mocked(link.now.list).mockClear();
    await press(() => view.result.current!.repick(workAccount, 'Choose'));
    expect(view.result.current!.busy).toEqual({ act: 'repick', id: workAccount });
    await press(() => view.result.current!.choose(workAccount));
    expect(link.now.openNewTasksOn).not.toHaveBeenCalled();
    await act(async () => close(null));
    expect(view.result.current!.busy).toBeNull();
    expect(link.now.list).not.toHaveBeenCalled();
  });

  it('asks an account anew once its folder was named again', async () => {
    const view = await show();
    const tool = heldTool();
    link.now = scriptedAgentAccounts(tool);
    await press(() => view.result.current!.repick(workAccount, 'Choose'));
    expect(accounts(view)[1]!.signIn).toMatchObject({ is: 'asking' });
  });
});

describe('adding', () => {
  const folders: FoundFolder[] = [
    { id: 'one', folder: '/Users/sam/.claude-personal', isAnotherApps: false },
    { id: 'two', folder: '/Users/sam/Library/Application Support/other-app/claude/2', isAnotherApps: true },
    { id: 'listed', folder: '/Users/sam/.claude-work', isAnotherApps: false },
    { id: 'out', folder: '/Users/sam/.claude-old', isAnotherApps: false },
  ];
  const added = vi.fn();
  async function search() {
    const view = renderHook(({ open }) => useAccountSearch({ open, listed: [null, '/Users/sam/.claude-work'], onAdded: added }), { initialProps: { open: false } });
    await settle();
    return view;
  }
  beforeEach(() => added.mockClear());

  it('looks only while it is open, and offers those signed in and not on the list', async () => {
    const tool = heldTool();
    link.now = scriptedAgentAccounts({ ...tool, find: vi.fn(async () => ({ is: 'done' as const, value: folders })) });
    const view = await search();
    expect(link.now.find).not.toHaveBeenCalled();
    expect(view.result.current.looking).toBe(false);
    view.rerender({ open: true });
    await settle();
    await tool.asked[0]!.answer(signedInAtWork);
    expect(view.result.current).toMatchObject({ looking: true, found: [{ id: 'one', address: 'sam@work.example', isAnotherApps: false }] });
    await tool.asked[1]!.answer(signedInAtWork);
    await tool.asked[2]!.answer({ ...signedInAtWork, sameAs: workAccount });
    await tool.asked[3]!.answer({ ...signedInAtWork, signIn: { is: 'signedOut' } } as SignInSeen);
    expect(view.result.current.looking).toBe(false);
    expect(view.result.current.found.map(({ id, isAnotherApps }) => [id, isAnotherApps])).toEqual([['one', false], ['two', true]]);
    view.rerender({ open: false });
    expect(view.result.current.found).toEqual([]);
  });

  it('finds an account that was signed in since the last look', async () => {
    let now = { ...signedInAtWork, signIn: { is: 'signedOut' } } as SignInSeen;
    let shared: SignInSeen | null = null;
    const whoIsSignedIn = async (_tool: string, _id?: string, how?: { afresh?: boolean }) => (shared = how?.afresh ? now : (shared ?? now));
    link.now = scriptedAgentAccounts({ find: async () => ({ is: 'done', value: folders.slice(0, 1) }), whoIsSignedIn });
    const view = await search();
    view.rerender({ open: true });
    await settle();
    expect(view.result.current).toMatchObject({ looking: false, found: [] });
    view.rerender({ open: false });
    now = signedInAtWork;
    view.rerender({ open: true });
    await settle();
    expect(view.result.current.found).toMatchObject([{ id: 'one', address: 'sam@work.example' }]);
  });

  it('waits for the question that was late, and puts no second one beside it', async () => {
    vi.useFakeTimers();
    const tool = heldTool();
    const whoIsSignedIn = vi.fn(tool.whoIsSignedIn);
    link.now = scriptedAgentAccounts({ find: async () => ({ is: 'done', value: folders.slice(0, 1) }), whoIsSignedIn });
    const view = await search();
    view.rerender({ open: true });
    await settle();
    await tool.asked[0]!.answer(null);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(whoIsSignedIn.mock.calls.map(([, , how]) => how?.afresh)).toEqual([true, false]);
  });

  it('looks again as the person comes back, keeps what it found, and names a folder nobody uses', async () => {
    let there = folders.slice(0, 1);
    link.now = scriptedAgentAccounts({ find: vi.fn(async () => ({ is: 'done' as const, value: there })) });
    const view = await search();
    await press(() => { window.dispatchEvent(new Event('focus')); });
    expect(link.now.find, 'closed').not.toHaveBeenCalled();
    view.rerender({ open: true });
    await settle();
    expect(view.result.current.nextFolder).toBe('.claude-work-2');
    there = [...there, { id: 'new', folder: '/Users/sam/.claude-work-2', isAnotherApps: false }, { id: 'same', folder: '/Users/sam/.claude-work-3', isAnotherApps: false }];
    vi.mocked(link.now.whoIsSignedIn).mockImplementation(async (_tool, id) => ({ ...signedInAtWork, sameAs: id === 'same' ? workAccount : null }) as SignInSeen);
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(view.result.current.found.map(({ id }) => id), 'while it looks').toEqual(['one']);
    await settle();
    expect(view.result.current.found.map(({ id }) => id)).toEqual(['one', 'new']);
    expect(view.result.current.nextFolder).toBe('.claude-work-4');
    expect(vi.mocked(link.now.whoIsSignedIn).mock.calls.at(-1)![2], 'not the answer from before they left').toEqual({ afresh: true });
  });

  it('adds a found folder and one from the picker, and says why one was refused', async () => {
    link.now = scriptedAgentAccounts({
      find: async () => ({ is: 'done', value: folders.slice(0, 1) }),
      chooseFolder: async () => ({ is: 'done', value: { id: 'picked', folder: '/x', isAnotherApps: false } }),
      add: vi.fn(async (id: string) => (id === 'picked' ? { is: 'refused' as const, why: { is: 'notSignedIn' as const } } : { is: 'done' as const, value: 'new' })),
    });
    const view = await search();
    view.rerender({ open: true });
    await settle();
    await press(() => view.result.current.chooseFolder('Choose'));
    expect(view.result.current.refusal).toEqual({ why: { is: 'notSignedIn' }, folder: '/x' });
    expect(added).not.toHaveBeenCalled();
    await press(() => view.result.current.add('one'));
    expect(added).toHaveBeenCalledExactlyOnceWith('new');
    expect(view.result.current).toMatchObject({ found: [], refusal: null, adding: null });
  });

  it('adds the address that showed beside the folder, and shows the new one where it changed since', async () => {
    const add = vi.fn(async (_found: string, shown?: string): Promise<AccountTold<string>> =>
      shown === 'kim@else.example' ? { is: 'done', value: 'one' } : { is: 'refused', why: { is: 'signInChanged', now: 'kim@else.example' } });
    link.now = scriptedAgentAccounts({ find: async () => ({ is: 'done', value: folders.slice(0, 1) }), add });
    const view = await search();
    view.rerender({ open: true });
    await settle();
    await press(() => view.result.current.add('one'));
    expect(added).not.toHaveBeenCalled();
    expect(view.result.current).toMatchObject({ found: [{ id: 'one', address: 'kim@else.example' }], refusal: { why: { is: 'signInChanged' } } });
    await press(() => view.result.current.add('one'));
    expect(add.mock.calls).toEqual([['one', 'sam@work.example'], ['one', 'kim@else.example']]);
    expect(added).toHaveBeenCalledOnce();
  });

  it('ends looking when nothing was found or the search failed', async () => {
    const view = await search();
    view.rerender({ open: true });
    await settle();
    expect(view.result.current).toMatchObject({ looking: false, found: [], refusal: null });
    link.now = scriptedAgentAccounts({ find: () => Promise.reject(new Error('no')) });
    view.rerender({ open: false });
    view.rerender({ open: true });
    await settle();
    expect(view.result.current).toMatchObject({ looking: false, refusal: { why: { is: 'notKept' }, folder: null } });
  });
});
