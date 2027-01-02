import { describe, expect, it, vi } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask, StartedWorkLink, TaskTerminal, Told } from '@/shared/lib/started-work/started-work-link';
import type { AgentDoing } from '@/widgets/work-monitor';

import { NEW_TASK } from './start-boxes';
import { shownPlainOf } from './task-terminals';
import { endsWithAtlas } from './work-desk';
import { claude, deskOver, endedClaude, shell } from './work-desk.fixture';

describe('the desk', () => {
  it('asks for the list as a program ends, with nobody looking, so what still runs is counted right', async () => {
    const { desk, opened, listed } = deskOver([{ ...startedTask, terminals: [shell] }]);
    await desk.refresh();
    expect(endsWithAtlas(desk.read()).terminals).toBe(1);
    listed.tasks = [{ ...startedTask, terminals: [{ ...shell, isRunning: false }] }];
    opened.get('s1')!.finish();
    await vi.waitFor(() => expect(endsWithAtlas(desk.read()).terminals).toBe(0));
  });

  it('asks for the list as an agent reports how it stands, and not at the next look of the clock', async () => {
    const told = (state: 'working' | 'waitsForLeave'): TaskTerminal => ({ ...claude, told: { state, since: null, drewAt: null } });
    const { desk, opened, listed } = deskOver([{ ...startedTask, terminals: [told('working')] }]);
    await desk.refresh();
    listed.tasks = [{ ...startedTask, terminals: [told('waitsForLeave')] }];
    opened.get(claude.id)!.report();
    await vi.waitFor(() => expect(desk.read().tasks![0]!.terminals[0]!.told!.state).toBe('waitsForLeave'));
  });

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

  it('shows the terminal beside a closed one, and the agent once none is left', async () => {
    const shells = ['s1', 's2', 's3'].map((id) => ({ ...shell, id }));
    const { desk, listed } = deskOver([{ ...startedTask, terminals: [claude, ...shells] }]);
    await desk.refresh();
    const close = async (id: string) => {
      desk.showTerminal(startedTask.id, id);
      const left = listed.tasks[0]!.terminals.filter((terminal) => terminal.id !== id);
      const closing = desk.closeTerminal(id);
      listed.tasks = [{ ...startedTask, terminals: left }];
      await closing;
      return shownPlainOf(desk.read().tasks![0]!, desk.read().shown)?.id ?? null;
    };
    expect(await close('s3')).toBe('s2');
    expect(await close('s1')).toBe('s2');
    expect(await close('s2')).toBeNull();
  });

  it('shows the terminal beside a closed one also where its exit is heard before the end answers', async () => {
    const shells = ['s1', 's2', 's3'].map((id) => ({ ...shell, id }));
    const { desk, end, listed } = deskOver([{ ...startedTask, terminals: [claude, ...shells] }]);
    end.mockImplementationOnce(async () => {
      listed.tasks = [{ ...startedTask, terminals: [claude, ...shells.slice(0, 2)] }];
      await desk.refresh();
    });
    await desk.refresh();
    desk.showTerminal(startedTask.id, 's3');
    await desk.closeTerminal('s3');
    expect(shownPlainOf(desk.read().tasks![0]!, desk.read().shown)?.id).toBe('s2');
  });

  it('shows and focuses a terminal the person opened, at the size of the one in its place', async () => {
    const { desk, link, listed, opened } = deskOver([{ ...startedTask, terminals: [claude, shell] }]);
    await desk.refresh();
    desk.openTask(startedTask.id);
    listed.tasks = [{ ...startedTask, terminals: [claude, shell, { ...shell, id: 't2' }] }];
    await desk.openTerminal(startedTask.id);
    expect(link.openTerminal).toHaveBeenCalledWith(startedTask.id, { cols: 90, rows: 29 });
    expect(shownPlainOf(desk.read().tasks![0]!, desk.read().shown)?.id).toBe('t2');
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

  it('closes a terminal Claude Code left for good, though Rust lists it on', async () => {
    const left = { ...endedClaude, id: 't0', isRunning: false };
    const { desk, link } = deskOver([{ ...startedTask, terminals: [left, claude] }]);
    await desk.refresh();
    await desk.closeTerminal('t0');
    vi.mocked(link.list).mockResolvedValue({ is: 'done', value: [{ ...startedTask, terminals: [left, claude] }] });
    await desk.refresh();
    expect(desk.read().tasks![0]!.terminals.map(({ id }) => id)).toEqual(['t1']);
  });

  it('clears the terminals Continue left behind once the conversation is there, and none a program may run in', async () => {
    const left = (id: string): TaskTerminal => ({ ...endedClaude, id });
    const { desk, runsProgram } = deskOver([{ ...startedTask, terminals: [left('busy'), left('idle'), claude] }]);
    runsProgram.mockImplementation(async (id?: string) => id === 'busy');
    const shownIds = () => desk.read().tasks![0]!.terminals.map(({ id }) => id);
    await desk.refresh();
    await desk.tidyTabs();
    expect(shownIds(), 'nothing of the new conversation was seen yet').toHaveLength(3);
    desk.sawAnswer('t1');
    await desk.tidyTabs();
    expect(shownIds()).toEqual(['busy', 't1']);
  });

  it('drops a branch name typed for one project when another is chosen, and keeps the sentence', async () => {
    const { desk } = deskOver([]);
    const look = (root: string) => desk.keepLook({ root } as Parameters<typeof desk.keepLook>[0]);
    look('/code/shop');
    desk.editBox(NEW_TASK, { text: 'fix login', branch: 'mine', model: 'opus' });
    look('/code/shop');
    expect(desk.read().boxes[NEW_TASK]).toMatchObject({ branch: 'mine' });
    look('/code/other');
    expect(desk.read().boxes[NEW_TASK]).toMatchObject({ text: 'fix login', branch: null, model: null });
    desk.editBox(NEW_TASK, { model: 'opus' });
    look('/code/shop');
    expect(desk.read().boxes[NEW_TASK], 'a model alone').toMatchObject({ model: null });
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

  it('counts a start from the look that first saw it until the agent has begun', async () => {
    const { desk, clock } = deskOver([startedTask]);
    const look = (atMs: number, does: AgentDoing) => {
      clock.nowMs = atMs;
      desk.sawAgents(new Map([[startedTask.id, does]]));
      return desk.read().startingSinceMs[startedTask.id];
    };
    await desk.refresh();
    expect(look(0, 'starts')).toBe(0);
    expect(look(600_000, 'starts')).toBe(0);
    expect(look(605_000, 'works')).toBeUndefined();
  });

  it.each(['is written to', 'works'] as const)('holds an agent that Continue opened as reopened until it %s', async (then) => {
    const { desk, listed, opened, clock } = deskOver([{ ...startedTask, holdsMessage: false }]);
    await desk.refresh();
    listed.tasks = [{ ...startedTask, holdsMessage: false, terminals: [{ ...claude, id: 't2' }] }];
    await desk.continueTask(startedTask.id);
    expect([...desk.read().reopened]).toEqual(['t2']);
    desk.sawAgents(new Map([[startedTask.id, 'rests']]));
    expect(desk.read().reopened.size).toBe(1);
    if (then === 'works') desk.sawAgents(new Map([[startedTask.id, 'works']]));
    else {
      clock.nowMs = 7000;
      opened.get('t2')!.enter();
      expect(desk.read().enterAtMs).toEqual({ t2: 7000 });
      expect(desk.read().answered.has('t2')).toBe(true);
    }
    expect(desk.read().reopened.size).toBe(0);
  });

  it('gives the agent what the person says next, and holds it as at work and not as reopened', async () => {
    const { desk, link, listed } = deskOver([{ ...startedTask, holdsMessage: false }]);
    await desk.refresh();
    listed.tasks = [{ ...startedTask, holdsMessage: false, terminals: [{ ...claude, id: 't2' }] }];
    expect(await desk.continueTask(startedTask.id, 'And the tests')).toBe('t2');
    expect(vi.mocked(link.continueTask).mock.calls[0]!.slice(0, 2)).toEqual([startedTask.id, 'And the tests']);
    expect(desk.read().reopened.size).toBe(0);
  });

  it('takes a second press on Continue for the first until a list tells of the agent it opened', async () => {
    const answers: (() => void)[] = [];
    const stopped = { ...startedTask, terminals: [endedClaude] };
    const list = vi.fn(async (): Promise<Told<StartedTask[]>> => ({ is: 'done', value: [stopped] }));
    const { desk, link } = deskOver([stopped], { list });
    await desk.refresh();
    vi.mocked(link.continueTask).mockResolvedValueOnce({ is: 'done', value: 't2' }).mockResolvedValue({ is: 'refused', why: { is: 'agentRuns' } });
    list.mockImplementation(() => new Promise((resolve) => void answers.push(() => resolve({ is: 'done', value: [{ ...startedTask, terminals: [{ ...claude, id: 't2' }] }] }))));
    const presses = [desk.continueTask(startedTask.id), desk.continueTask(startedTask.id)];
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    // The look that the screen takes on its own overtakes the one of the press.
    const look = desk.refresh();
    answers[0]!();
    await Promise.all(presses);
    await desk.continueTask(startedTask.id);
    expect(desk.read().refusal).toBeNull();
    expect(link.continueTask).toHaveBeenCalledTimes(1);
    answers[1]!();
    await look;
    list.mockResolvedValue({ is: 'done', value: [stopped] });
    await desk.continueTask(startedTask.id);
    expect(link.continueTask, 'it can be pressed again once the list was told').toHaveBeenCalledTimes(2);
  });

  it('goes on with one of several without the focus, and hands back why one did not', async () => {
    const resting = { ...startedTask, terminals: [], canContinue: true, cutOff: 'atWork' as const };
    const why = { is: 'tooManyTerminals' as const, most: 7 };
    const continueTask = vi.fn<StartedWorkLink['continueTask']>(async () => ({ is: 'refused', why }));
    const { desk, listed, opened } = deskOver([resting], { continueTask });
    await desk.refresh();
    desk.openTask(startedTask.id);
    expect(await desk.continueAmongOthers(startedTask.id, 'go on')).toEqual({ is: 'refused', why });
    expect(desk.read().refusal).toBeNull();
    continueTask.mockImplementationOnce(async () => {
      listed.tasks = [startedTask];
      return { is: 'done', value: claude.id };
    });
    expect(await desk.continueAmongOthers(startedTask.id, 'go on')).toEqual({ is: 'done', value: claude.id });
    expect(continueTask.mock.calls[1]!.slice(0, 2)).toEqual([startedTask.id, 'go on']);
    expect(desk.read().continued.has(claude.id)).toBe(true);
    expect(opened.get(claude.id)!.focus).not.toHaveBeenCalled();
  });

  it('asks once for a Continue pressed twice, so no refusal of the second press stays', async () => {
    const answers: ((told: Told<string>) => void)[] = [];
    const { desk, link } = deskOver([{ ...startedTask, holdsMessage: false }], { continueTask: vi.fn(() => new Promise<Told<string>>((answer) => answers.push(answer))) });
    await desk.refresh();
    const presses = [desk.continueTask(startedTask.id), desk.continueTask(startedTask.id)];
    answers.forEach((answer, press) => answer(press === 0 ? { is: 'done', value: 't2' } : { is: 'refused', why: { is: 'agentRuns' } }));
    await Promise.all(presses);
    expect(link.continueTask).toHaveBeenCalledOnce();
    expect(desk.read().refusal).toBeNull();
    answers.length = 0;
    const later = desk.continueTask(startedTask.id);
    answers[0]?.({ is: 'done', value: 't3' });
    await later;
    expect(link.continueTask).toHaveBeenCalledTimes(2);
  });

  it('holds no agent as reopened that goes on with the message Atlas kept for it', async () => {
    const { desk } = deskOver([{ ...startedTask, holdsMessage: true }]);
    await desk.refresh();
    await desk.continueTask(startedTask.id);
    expect(desk.read().reopened.size).toBe(0);
  });
});

describe('ending, and what goes with it', () => {
  const making: StartedTask = { ...startedTask, phase: { is: 'making' }, terminals: [] };

  it('says that a start is stopping until the list says it is over', async () => {
    const { desk, listed } = deskOver([making], { end: vi.fn(async () => ({ is: 'done', value: { is: 'stopping' } }) as const) });
    await desk.refresh();
    await desk.endTask(making.id);
    expect(desk.read().stopping.has(making.id)).toBe(true);
    listed.tasks = [{ ...making, phase: { is: 'ready' } }];
    await desk.refresh();
    expect(desk.read().stopping.size).toBe(0);
  });

  it('clears the damaged notes and no other, and says when one stayed', async () => {
    const lost = vi.fn(async () => ({ is: 'done' as const, value: [{ id: 'a', why: 'damaged' as const }, { id: 'b', why: 'writtenByNewerAtlas' as const }, { id: null, why: 'unreadable' as const }] }));
    const { desk, link } = deskOver([], { lost });
    await desk.readLost();
    await desk.clearLost();
    expect(link.takeOff).toHaveBeenCalledExactlyOnceWith('a');
    expect(desk.read().isLostKeptOn).toBe(false);
    vi.mocked(link.takeOff).mockResolvedValueOnce({ is: 'refused', why: { is: 'lineStays', reason: 'read-only' } });
    await desk.clearLost();
    expect(desk.read().isLostKeptOn).toBe(true);
  });

  it('says nothing went wrong where the person ended the start themselves', async () => {
    const { desk } = deskOver([startedTask], { continueTask: vi.fn(async () => ({ is: 'refused' as const, why: { is: 'ended' as const } })) });
    await desk.refresh();
    await desk.continueTask(startedTask.id);
    expect(desk.read().refusal).toBeNull();
  });

  it('ends without a question only what is known to run nothing', async () => {
    const { desk, runsProgram } = deskOver([]);
    expect(await desk.runsNothing(['s1'])).toBe(false);
    runsProgram.mockResolvedValue(false);
    expect(await desk.runsNothing(['s1', 's2'])).toBe(true);
    runsProgram.mockResolvedValueOnce(true);
    expect(await desk.runsNothing(['s1', 's2'])).toBe(false);
  });

  it('names what ending a task cuts off, and nothing where only shells stand', async () => {
    const { desk, runsProgram } = deskOver([]);
    const task = { ...startedTask, terminals: [claude, shell] };
    expect(await desk.stoppedByEnding(task)).toBe('both');
    expect(await desk.stoppedByEnding({ ...task, terminals: [shell] })).toBe('programs');
    runsProgram.mockResolvedValue(false);
    expect(await desk.stoppedByEnding(task)).toBe('agent');
    expect(await desk.stoppedByEnding({ ...task, terminals: [shell] })).toBeNull();
  });

  it('counts what quitting would end: open terminals, sentences no agent was given, and works it could not keep', async () => {
    const { desk, listed } = deskOver([{ ...startedTask, terminals: [claude, shell, { ...endedClaude, id: 't0', isRunning: false }] }]);
    await desk.refresh();
    expect(endsWithAtlas(desk.read())).toEqual({ terminals: 2, agents: 1, holdsWords: false, notKept: 0 });
    listed.tasks = [making];
    await desk.refresh();
    expect(endsWithAtlas(desk.read())).toEqual({ terminals: 0, agents: 0, holdsWords: true, notKept: 0 });
    listed.tasks = [{ ...startedTask, terminals: [], canContinue: true, holdsMessage: true }];
    await desk.refresh();
    expect(endsWithAtlas(desk.read()), 'a refused start holds its message in memory alone').toEqual({ terminals: 0, agents: 0, holdsWords: true, notKept: 0 });
    listed.tasks = [{ ...startedTask, terminals: [], isKept: false }];
    await desk.refresh();
    expect(endsWithAtlas(desk.read()).notKept).toBe(1);
    await desk.takeOff(startedTask.id);
    expect(endsWithAtlas(desk.read()).notKept, 'the person took it off').toBe(0);
  });

  it('lets a quit ask about what is written for a new task only while it starts', async () => {
    const { desk } = deskOver([], { start: () => new Promise(() => undefined) });
    await desk.refresh();
    desk.editBox(NEW_TASK, { text: 'fix login', project: '/code/shop' });
    expect(endsWithAtlas(desk.read()).holdsWords).toBe(false);
    void desk.startBox(NEW_TASK, '/code/shop');
    expect(endsWithAtlas(desk.read()).holdsWords).toBe(true);
  });
});
