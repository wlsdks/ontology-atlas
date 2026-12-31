import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OwnFolder } from '@/shared/contract/project-terminals';
import type { Told } from '@/shared/lib/started-work/started-work-link';

import { createProjectDesk, type ProjectTerminal } from './project-desk';
import { createStartedPrograms, type Startable } from './started-programs';

const ROOT = '/sample/shop';
const claude: Startable = { line: 'claude', name: 'Claude Code', agent: 'claudeCode' };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function deskOver(running: string[] = []) {
  const folder: OwnFolder = { id: 'own-1', folder: ROOT, branch: 'main', commands: [], terminals: running.map((terminal) => ({ terminal, isOnAccount: true })), isAccountUnknown: false };
  const typed = new Map<string, () => void>();
  const sent = new Map<string, (text: string) => void>();
  const terminals = new Map<string, { focus: ReturnType<typeof vi.fn>; forgoFocus: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn> }>();
  const ended = new Set<string>();
  /** What the system says of each terminal; a no where it is not named. */
  const runs = new Map<string, boolean | null>();
  let made = 0;
  const openShell = vi.fn(async (): Promise<Told<string>> => {
    const id = `new-${(made += 1)}`;
    folder.terminals.push({ terminal: id, isOnAccount: true });
    return { is: 'done', value: id };
  });
  const end = vi.fn(() => Promise.resolve());
  const runsProgram = vi.fn(async (id: string) => runs.get(id) ?? (runs.has(id) ? null : false));
  const window = { isHidden: false };
  const desk = createProjectDesk({
    read: () => Promise.resolve({ is: 'done', value: { ...folder, terminals: folder.terminals.filter(({ terminal }) => !ended.has(terminal)) } }),
    openShell,
    end,
    runsProgram,
    isHidden: () => window.isHidden,
    programsThere: async () => new Map([['new-1', [70, 71]]]),
    programs: createStartedPrograms(() => Promise.resolve(null), () => 0),
    open: (id) => {
      const shown = { focus: vi.fn(), forgoFocus: vi.fn(), run: vi.fn(async (_line: string, may: Promise<boolean> = Promise.resolve(true)) => may) };
      terminals.set(id, shown);
      return {
        ...shown,
        library: { cols: 120, rows: 40 },
        onStatus: () => () => {},
        onKeyTyped: (listener: () => void) => (typed.set(id, listener), () => void typed.delete(id)),
        onSent: (listener: (text: string) => void) => (sent.set(id, listener), () => void sent.delete(id)),
        status: () => ({ hasEnded: ended.has(id) }),
        close: vi.fn(),
      } as unknown as ProjectTerminal;
    },
  });
  const ids = () => desk.of(ROOT).tabs.map(({ id }) => id);
  return { desk, openShell, end, typed, sent, terminals, ids, runs, runsProgram, window, ended, folder };
}

describe('the terminals of a project folder', () => {
  it('opens one by the id Rust gave the folder, once however often the person comes', async () => {
    const { desk, openShell, ids } = deskOver();
    await Promise.all([desk.arrive(ROOT), desk.arrive(ROOT)]);
    await desk.arrive(ROOT);
    expect(ids()).toEqual(['new-1']);
    expect(openShell).toHaveBeenCalledExactlyOnceWith('own-1', expect.anything());
  });

  it('starts the first shell, and the one that takes its place, at the size its place holds', async () => {
    const { desk, openShell } = deskOver();
    await desk.arrive(ROOT, { cols: 80, rows: 30 });
    await desk.close(ROOT, 'new-1');
    expect(openShell.mock.calls).toEqual([['own-1', { cols: 80, rows: 30 }], ['own-1', { cols: 80, rows: 30 }]]);
  });

  it('gives the first terminal the keyboard asked for it, and none once the person went on in the list', async () => {
    const [asked, wentOn] = [deskOver(), deskOver()];
    for (const { desk } of [asked, wentOn]) desk.focus(ROOT);
    wentOn.desk.forgoFocus();
    await Promise.all([asked.desk.arrive(ROOT), wentOn.desk.arrive(ROOT)]);
    expect(asked.terminals.get('new-1')!.focus).toHaveBeenCalledOnce();
    expect(wentOn.terminals.get('new-1')!.focus).not.toHaveBeenCalled();
    wentOn.desk.forgoFocus();
    expect(wentOn.terminals.get('new-1')!.forgoFocus, 'one opened and not drawn yet').toHaveBeenCalledOnce();
  });

  it('finds those that run there, and opens none beside them', async () => {
    const { desk, openShell, ids } = deskOver(['left-1', 'left-2']);
    await desk.arrive(ROOT);
    expect(ids()).toEqual(['left-1', 'left-2']);
    expect(desk.of(ROOT)).toMatchObject({ shown: 'left-1', startsIn: null });
    expect(openShell).not.toHaveBeenCalled();
  });

  it('takes the start lines away at the first key, and at a press runs it in the same terminal', async () => {
    const first = deskOver();
    await first.desk.arrive(ROOT);
    expect(first.desk.of(ROOT).startsIn).toBe('new-1');
    first.typed.get('new-1')!();
    expect(first.desk.of(ROOT).startsIn).toBeNull();

    const second = deskOver();
    await second.desk.arrive(ROOT);
    await second.desk.startHere(ROOT, claude);
    expect(second.terminals.get('new-1')!.run).toHaveBeenCalledExactlyOnceWith('claude', expect.anything());
    expect([second.ids(), second.desk.of(ROOT).startsIn]).toEqual([['new-1'], null]);
  });

  it('closes to the tab beside, keeps each number, and brings the first screen again after the last one', async () => {
    const { desk, end, ids } = deskOver();
    await desk.arrive(ROOT);
    await desk.openTab(ROOT);
    await desk.openTab(ROOT, claude);
    desk.choose(ROOT, 'new-2');
    await desk.close(ROOT, 'new-2');
    expect(desk.of(ROOT)).toMatchObject({ shown: 'new-3', tabs: [{ number: 1 }, { number: 3 }] });
    await desk.close(ROOT, 'new-1');
    await desk.close(ROOT, 'new-3');
    expect(end).toHaveBeenCalledTimes(3);
    expect(ids()).toEqual(['new-4']);
    expect(desk.of(ROOT).startsIn).toBe('new-4');
  });

  it('starts Claude Code in a tab of its own once the account was changed since the shell opened', async () => {
    const { desk, folder, terminals, ids } = deskOver();
    await desk.arrive(ROOT);
    folder.terminals = [{ terminal: 'new-1', isOnAccount: false }];
    await desk.startHere(ROOT, claude);
    await expect(terminals.get('new-1')!.run.mock.results[0]!.value).resolves.toBe(false);
    expect(ids()).toEqual(['new-1', 'new-2']);
    expect(terminals.get('new-2')!.run).toHaveBeenCalledWith('claude', undefined);
  });

  it('says of a tab opened now that the account could not be read', async () => {
    const { desk, folder } = deskOver();
    await desk.arrive(ROOT);
    folder.isAccountUnknown = true;
    await desk.openTab(ROOT, claude);
    await vi.waitFor(() => expect(desk.of(ROOT).start?.isAccountUnknown).toBe(true));
  });

  it('counts a terminal only while a program runs in it, or it cannot be told', async () => {
    const { desk, sent, runs } = deskOver();
    await desk.arrive(ROOT);
    await vi.advanceTimersByTimeAsync(1000);
    expect(desk.running(), 'a shell at its prompt').toEqual([]);
    sent.get('new-1')!('ls');
    expect(desk.running()).toEqual([]);
    runs.set('new-1', true);
    sent.get('new-1')!('\r');
    expect(desk.running(), 'at once, before anything is asked').toEqual(['new-1']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(desk.running()).toEqual(['new-1']);
    runs.set('new-1', null);
    await desk.askWhatRuns();
    expect(desk.running(), 'not told').toEqual(['new-1']);
    runs.set('new-1', false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(desk.running(), 'it ended by itself').toEqual([]);
  });

  it('asks nothing while the window is hidden, and at Quit all the same', async () => {
    const { desk, runs, runsProgram, window } = deskOver();
    runs.set('new-1', true);
    await desk.arrive(ROOT);
    await vi.advanceTimersByTimeAsync(1000);
    window.isHidden = true;
    runsProgram.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runsProgram).not.toHaveBeenCalled();
    runs.set('new-1', false);
    await desk.askWhatRuns();
    expect(desk.running()).toEqual([]);
  });

  it('says the branch anew once what ran in the folder is over, and at a later look', async () => {
    const { desk, sent, runs, folder } = deskOver();
    await desk.arrive(ROOT);
    await vi.advanceTimersByTimeAsync(1000);
    folder.branch = 'fix/total';
    sent.get('new-1')!('\r');
    runs.set('new-1', true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(desk.of(ROOT).start?.branch, 'it still runs').toBe('main');
    runs.set('new-1', false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(desk.of(ROOT).start?.branch).toBe('fix/total');
    folder.branch = 'fix/tax';
    await desk.seeStart(ROOT);
    expect(desk.of(ROOT).start?.branch).toBe('fix/tax');
  });

  it('finds the tab an agent runs in by the number of its program', async () => {
    const { desk } = deskOver();
    await desk.arrive(ROOT);
    await desk.seePrograms();
    expect(desk.tabOf(71)).toEqual({ project: ROOT, id: 'new-1' });
    expect(desk.tabOf(72)).toBeNull();
  });

  it('opens a tab for each of two quick presses', async () => {
    const { desk, ids } = deskOver();
    await desk.arrive(ROOT);
    await Promise.all([desk.openTab(ROOT), desk.openTab(ROOT)]);
    expect(ids()).toEqual(['new-1', 'new-2', 'new-3']);
  });

  it('shows whoever comes back a terminal that runs, not the one whose end they saw', async () => {
    const { desk, ended, ids } = deskOver();
    await desk.arrive(ROOT);
    ended.add('new-1');
    await desk.arrive(ROOT);
    expect([ids(), desk.of(ROOT).shown]).toEqual([['new-2'], 'new-2']);
  });
});
