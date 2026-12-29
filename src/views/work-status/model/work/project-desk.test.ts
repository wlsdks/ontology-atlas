import { describe, expect, it, vi } from 'vitest';

import type { OwnFolder } from '@/shared/contract/project-terminals';
import type { Told } from '@/shared/lib/started-work/started-work-link';

import { createProjectDesk, type ProjectTerminal } from './project-desk';
import { createStartedPrograms, type Startable } from './started-programs';

const ROOT = '/sample/shop';
const claude: Startable = { line: 'claude', name: 'Claude Code', agent: 'claudeCode' };

function deskOver(running: string[] = []) {
  const folder: OwnFolder = { id: 'own-1', folder: ROOT, branch: 'main', commands: [], terminals: running };
  const typed = new Map<string, () => void>();
  const terminals = new Map<string, { focus: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn> }>();
  let made = 0;
  const openShell = vi.fn(async (): Promise<Told<string>> => ({ is: 'done', value: `new-${(made += 1)}` }));
  const end = vi.fn(() => Promise.resolve());
  const desk = createProjectDesk({
    read: () => Promise.resolve({ is: 'done', value: folder }),
    openShell,
    end,
    programs: createStartedPrograms(() => Promise.resolve(null), () => 0),
    open: (id) => {
      const shown = { focus: vi.fn(), run: vi.fn() };
      terminals.set(id, shown);
      return {
        ...shown,
        library: { cols: 120, rows: 40 },
        onStatus: () => () => {},
        onKeyTyped: (listener: () => void) => (typed.set(id, listener), () => void typed.delete(id)),
        status: () => ({ hasEnded: false }),
        close: vi.fn(),
      } as unknown as ProjectTerminal;
    },
  });
  const ids = () => desk.of(ROOT).tabs.map(({ id }) => id);
  return { desk, openShell, end, typed, terminals, ids };
}

describe('the terminals of a project folder', () => {
  it('opens one by the id Rust gave the folder, once however often the person comes', async () => {
    const { desk, openShell, ids } = deskOver();
    await Promise.all([desk.arrive(ROOT), desk.arrive(ROOT)]);
    await desk.arrive(ROOT);
    expect(ids()).toEqual(['new-1']);
    expect(openShell).toHaveBeenCalledExactlyOnceWith('own-1', expect.anything());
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
    second.desk.startHere(ROOT, claude);
    expect(second.terminals.get('new-1')!.run).toHaveBeenCalledExactlyOnceWith('claude');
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
});
