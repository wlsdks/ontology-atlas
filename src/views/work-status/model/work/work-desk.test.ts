import { describe, expect, it, vi } from 'vitest';

import { scriptedStartedWork, startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask, StartedWorkLink, TaskTerminal, Told } from '@/shared/lib/started-work/started-work-link';

import { createWorkDesk, NEW_TASK, shownTerminalOf, type AgentDoing } from './work-desk';

const claude = startedTask.terminals[0]!;
const shell: TaskTerminal = { id: 's1', kind: 'shell', isRunning: true, agent: null };
const endedClaude: TaskTerminal = { ...claude, agent: { is: 'ended', status: 0 } };

function deskOver(tasks: StartedTask[], calls: Partial<StartedWorkLink> = {}) {
  const listed = { tasks };
  const link = scriptedStartedWork({ list: vi.fn(async () => ({ is: 'done' as const, value: listed.tasks })), ...calls });
  const opened = new Map<string, { focus: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; library: { cols: number; rows: number } }>();
  const open = vi.fn((id: string) => {
    const terminal = { focus: vi.fn(), close: vi.fn(), library: { cols: 90, rows: 29 } };
    opened.set(id, terminal);
    return terminal;
  });
  const clock = { nowMs: 1000 };
  const end = vi.fn(async (id: string) => {
    listed.tasks = listed.tasks.map((task) => ({ ...task, terminals: task.terminals.filter((terminal) => terminal.id !== id) }));
  });
  return { desk: createWorkDesk({ link, open, end, now: () => clock.nowMs }), link, listed, open, opened, clock };
}

describe('the desk', () => {
  it('opens every listed terminal once, shown or not, and closes one that is gone', async () => {
    const { desk, open, opened, listed } = deskOver([{ ...startedTask, terminals: [claude, shell] }]);
    await desk.refresh();
    await desk.refresh();
    expect(open.mock.calls).toEqual([['t1'], ['s1']]);
    listed.tasks = [{ ...startedTask, terminals: [claude] }];
    await desk.refresh();
    expect(opened.get('s1')!.close).toHaveBeenCalledOnce();
    expect(opened.get('t1')!.close).not.toHaveBeenCalled();
  });

  it('renames no terminal when another is closed', async () => {
    const shells = ['s1', 's2', 's3'].map((id) => ({ ...shell, id }));
    const { desk } = deskOver([{ ...startedTask, terminals: [claude, ...shells] }]);
    await desk.refresh();
    await desk.closeTerminal('s2');
    expect([desk.numberOf('t1'), desk.numberOf('s1'), desk.numberOf('s3')]).toEqual([1, 1, 3]);
  });

  it('shows and focuses a terminal the person opened, at the size of the one on show', async () => {
    const { desk, link, listed, opened } = deskOver([startedTask]);
    await desk.refresh();
    desk.openTask(startedTask.id);
    listed.tasks = [{ ...startedTask, terminals: [claude, { ...shell, id: 't2' }] }];
    await desk.openTerminal(startedTask.id);
    expect(link.openTerminal).toHaveBeenCalledWith(startedTask.id, { cols: 90, rows: 29 });
    expect(shownTerminalOf(desk.read().tasks![0]!, desk.read().shown)?.id).toBe('t2');
    expect(opened.get('t2')!.focus).toHaveBeenCalledOnce();
  });

  it('does not take the focus for a terminal whose task was left meanwhile', async () => {
    const { desk, opened } = deskOver([startedTask]);
    await desk.refresh();
    desk.openTask(startedTask.id);
    const opening = desk.openTerminal(startedTask.id);
    desk.openTask(NEW_TASK);
    await opening;
    expect([...opened.values()].some(({ focus }) => focus.mock.calls.length > 0)).toBe(false);
  });

  it('keeps why a press opened nothing until another task is opened', async () => {
    const { desk } = deskOver([startedTask], { openTerminal: vi.fn(async () => ({ is: 'refused' as const, why: { is: 'tooManyTerminals' as const, most: 12 } })) });
    await desk.refresh();
    desk.openTask(startedTask.id);
    await desk.openTerminal(startedTask.id);
    expect(desk.read().refusal).toEqual({ task: startedTask.id, why: { is: 'tooManyTerminals', most: 12 } });
    desk.openTask(NEW_TASK);
    expect(desk.read().refusal).toBeNull();
  });

  it('drops an answer that a later question overtook', async () => {
    const answers: ((tasks: StartedTask[]) => void)[] = [];
    const { desk } = deskOver([], { list: () => new Promise<Told<StartedTask[]>>((resolve) => void answers.push((value) => resolve({ is: 'done', value }))) });
    const [early, late] = [desk.refresh(), desk.refresh()];
    answers[1]!([startedTask]);
    answers[0]!([]);
    await Promise.all([early, late]);
    expect(desk.read().tasks).toEqual([startedTask]);
  });

  it('says when an agent ended only where this page saw it run', async () => {
    const { desk, listed, clock } = deskOver([startedTask, { ...startedTask, id: 'before', terminals: [{ ...endedClaude, id: 't9' }] }]);
    await desk.refresh();
    clock.nowMs = 7000;
    listed.tasks = listed.tasks.map((task) => ({ ...task, terminals: task.terminals.map((terminal) => ({ ...terminal, agent: endedClaude.agent })) }));
    await desk.refresh();
    clock.nowMs = 9000;
    await desk.refresh();
    expect(desk.read().endedAtMs).toEqual({ [startedTask.id]: 7000 });
  });

  it('counts work from the look that first saw it, through a pause in looking, and never guesses a start', async () => {
    const { desk, clock } = deskOver([startedTask]);
    const look = (atMs: number, does: AgentDoing) => {
      clock.nowMs = atMs;
      desk.sawAgents(new Map([[startedTask.id, does]]));
      return desk.read().workingSinceMs[startedTask.id];
    };
    await desk.refresh();
    expect(look(0, 'starts')).toBeUndefined();
    expect(desk.read().startingSinceMs[startedTask.id]).toBe(0);
    expect(look(5000, 'works')).toBe(5000);
    expect(look(600_000, 'works')).toBe(5000);
    expect(look(605_000, 'rests')).toBeUndefined();
    expect(look(900_000, 'works')).toBeUndefined();
  });
});
