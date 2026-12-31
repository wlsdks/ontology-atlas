import { describe, expect, it, vi } from 'vitest';

import { plannedStart, scriptedStartedWork, startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask, StartedWorkLink, StartPreview, StartRequest, TaskTerminal, Told } from '@/shared/lib/started-work/started-work-link';

import { quietFolders } from './project-desk.fixture';
import { boxOf, createWorkDesk, endsWithAtlas, NEW_TASK, ticketOf, PUT_BACK_WITHIN_MS, shownPlainOf, canGoOn, plainTerminalsOf, stageTerminalOf } from './work-desk';
import { type AgentDoing } from '@/widgets/work-monitor';

const claude = startedTask.terminals[0]!;
const shell: TaskTerminal = { id: 's1', kind: 'shell', isRunning: true, agent: null };
const endedClaude: TaskTerminal = { ...claude, agent: { is: 'ended', status: 0 } };

const WHOLE = { branchTip: 'a1b2', leavesBranch: false };
const asTold = async () => true;
const RESTS: StartedTask = { ...startedTask, terminals: [] };

function deskOver(tasks: StartedTask[], calls: Partial<StartedWorkLink> = {}) {
  const listed = { tasks };
  const link = scriptedStartedWork({ list: vi.fn(async () => ({ is: 'done' as const, value: listed.tasks })), ...calls });
  const opened = new Map<string, { focus: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; library: { cols: number; rows: number }; enter: () => void; finish: () => void }>();
  const open = vi.fn((id: string) => {
    const heard: (() => void)[] = [];
    const told: (() => void)[] = [];
    let hasEnded = false;
    const terminal = { focus: vi.fn(), close: vi.fn(), library: { cols: 90, rows: 29 }, onEnter: (listener: () => void) => heard.push(listener), enter: () => heard.forEach((listener) => listener()),
      status: () => ({ hasEnded }), onStatus: (listener: () => void) => told.push(listener), finish: () => { hasEnded = true; told.forEach((listener) => listener()); } };
    opened.set(id, terminal);
    return terminal;
  });
  const clock = { nowMs: 1000 };
  const end = vi.fn(async (id: string) => {
    listed.tasks = listed.tasks.map((task) => ({ ...task, terminals: task.terminals.filter((terminal) => terminal.id !== id) }));
  });
  let id = 0;
  const asks = { report: true, ticket: true };
  const runsProgram = vi.fn(async (): Promise<boolean | null> => null);
  const folders = { tidy: vi.fn(async (_task: string) => true), bringBack: vi.fn(async (_task: string) => {}), letGo: vi.fn(async (_task: string, _branchTip: string | null) => true) };
  return { asks, end, runsProgram, folders, desk: createWorkDesk({ folders, link, open, end, runsProgram, now: () => clock.nowMs, newId: () => `box-${(id += 1)}`, asksReport: () => asks.report, writesTicket: () => asks.ticket }), link, listed, open, opened, clock };
}

describe('the desk', () => {
  it('asks for the list as a program ends, with nobody looking, so what still runs is counted right', async () => {
    const { desk, opened, listed } = deskOver([{ ...startedTask, terminals: [shell] }]);
    await desk.refresh();
    expect(endsWithAtlas(desk.read()).terminals).toBe(1);
    listed.tasks = [{ ...startedTask, terminals: [{ ...shell, isRunning: false }] }];
    opened.get('s1')!.finish();
    await vi.waitFor(() => expect(endsWithAtlas(desk.read()).terminals).toBe(0));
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

  it('goes on with a branch that is there, whatever name was typed for a new one', async () => {
    const { desk, link } = deskOver([]);
    desk.editBox(NEW_TASK, { text: 'go on', branch: 'mine', goesOnWith: 'refs/remotes/origin/login' });
    await desk.startBox(NEW_TASK, '/shop');
    const [, request] = vi.mocked(link.start).mock.calls[0]!;
    expect(request).toMatchObject({ message: 'go on', branch: null, goesOnWith: 'refs/remotes/origin/login', asksReport: true });
    expect(boxOf(desk.read().boxes, NEW_TASK).goesOnWith).toBeNull();
  });

  it('asks a terminal alone for no report, and words that come back stay with no agent', async () => {
    let refuse = (_: Awaited<ReturnType<StartedWorkLink['start']>>) => {};
    const { desk, link } = deskOver([], { start: vi.fn(() => new Promise<Awaited<ReturnType<StartedWorkLink['start']>>>((answer) => { refuse = answer; })) });
    desk.openTask(NEW_TASK);
    desk.editBox(NEW_TASK, { text: 'look at login', opensTerminalOnly: true });
    const starting = desk.startBox(NEW_TASK, '/shop');
    await vi.waitFor(() => expect(link.start).toHaveBeenCalled());
    expect(vi.mocked(link.start).mock.calls[0]![1]).toMatchObject({ opensTerminalOnly: true, asksReport: false });
    desk.openTask(NEW_TASK);
    expect(boxOf(desk.read().boxes, NEW_TASK).opensTerminalOnly).toBe(false);
    refuse({ is: 'refused', why: { is: 'busy' } });
    await starting;
    expect(boxOf(desk.read().boxes, NEW_TASK)).toMatchObject({ text: 'look at login', opensTerminalOnly: true });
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

describe('starting from the box', () => {
  const failedTask: StartedTask = { ...startedTask, id: 'box-1', phase: { is: 'failed', ended: 'failed', said: ['fatal: no'], left: { folder: null, branch: null } }, terminals: [], unsent: 'fix login' };

  it('makes the branch that is shown, goes on to its row, and leaves an empty box with an id of its own', async () => {
    const { desk, link, listed } = deskOver([]);
    vi.mocked(link.start).mockImplementation(async (id) => {
      const task = { ...startedTask, id };
      listed.tasks = [task];
      return { is: 'started', task };
    });
    await desk.refresh();
    desk.openTask(NEW_TASK);
    desk.editBox(NEW_TASK, { text: 'fix login' });
    expect(await desk.startBox(NEW_TASK, '/code/shop')).toBe('box-1');
    expect(link.start).toHaveBeenCalledWith('box-1', { repositoryPath: '/code/shop', message: 'fix login', branch: plannedStart.branch, asksReport: true, ticket: { is: 'written', asked: 'fix login' } }, expect.anything());
    expect(desk.read().open).toBe('box-1');
    expect(desk.read().boxes[NEW_TASK]).toMatchObject({ id: 'box-2', text: '', isStarting: false });
  });

  it('asks for a report only where the box shows the sentence, and has the answer about its length count it', async () => {
    const { asks, desk, link } = deskOver([], { start: vi.fn(async () => ({ is: 'refused', why: { is: 'noCommit' } }) as const) });
    const pressed = async () => {
      await desk.startBox(NEW_TASK, '/code/shop');
      return [vi.mocked(link.preview).mock.lastCall![0].asksReport, vi.mocked(link.start).mock.lastCall![1].asksReport];
    };
    desk.editBox(NEW_TASK, { text: 'fix login' });
    expect(await pressed()).toEqual([true, true]);
    asks.report = false;
    expect(await pressed()).toEqual([false, false]);
    asks.report = true;
    vi.mocked(link.preview).mockResolvedValue({ ...plannedStart, reportRequest: null });
    expect(await pressed()).toEqual([true, false]);
  });

  it('hands over the words as they were typed for the ticket, and none once Settings turned it off', async () => {
    const { asks, desk, link } = deskOver([], { start: vi.fn(async () => ({ is: 'refused', why: { is: 'noCommit' } }) as const) });
    const pressed = async () => {
      await desk.startBox(NEW_TASK, '/code/shop');
      return vi.mocked(link.start).mock.lastCall![1];
    };
    desk.editBox(NEW_TASK, { text: 'fix login', place: { slug: 'capabilities/login', title: 'Login', folder: 'src/login' } });
    expect(await pressed()).toMatchObject({ ticket: { is: 'written', asked: 'fix login' }, message: 'fix login\n\nPlace: Login (src/login)' });
    asks.ticket = false;
    expect((await pressed()).ticket).toBeUndefined();
    asks.ticket = true;
    desk.editBox(NEW_TASK, { text: ' ' });
    expect((await pressed()).ticket).toBeUndefined();
  });

  it('takes the ticket the box was filled from as long as the sentence names it and the task is of its repository', () => {
    const takes = { ticket: 'T-12', repository: '/code/shop/atlas', project: '/code/shop' };
    const taken = { is: 'taken', number: 'T-12', repository: '/code/shop/atlas' };
    const text = 'Show the heat\nT-12 티켓을 맡아서 해 주세요.';
    expect(ticketOf({ text, takes }, '/code/shop', true)).toEqual(taken);
    expect(ticketOf({ text, takes }, '/code/shop', false)).toEqual(taken);
    expect(ticketOf({ text, takes }, '/code/till', true)).toEqual({ is: 'written', asked: text });
    for (const other of ['fix login', 'as in T-120', 'as in XT-12']) expect(ticketOf({ text: other, takes }, '/code/shop', true)).toEqual({ is: 'written', asked: other });
    expect(ticketOf({ text, takes: null }, '/code/shop', false)).toBeUndefined();
  });

  it('keeps the text and the id through a refusal, so the next press is the same one', async () => {
    const { desk, link } = deskOver([], { start: vi.fn(async () => ({ is: 'refused', why: { is: 'noCommit' } }) as const) });
    desk.editBox(NEW_TASK, { text: 'fix login' });
    expect(await desk.startBox(NEW_TASK, '/code/shop')).toBeNull();
    expect(desk.read().boxes[NEW_TASK]).toMatchObject({ id: 'box-1', text: 'fix login', refusal: { is: 'noCommit' }, isStarting: false });
    await desk.startBox(NEW_TASK, '/code/shop');
    expect(vi.mocked(link.start).mock.calls.map(([id]) => id)).toEqual(['box-1', 'box-1']);
  });

  it('still takes its ticket after a refusal that came while the person was at the next task', async () => {
    let refuse = () => {};
    const start = vi.fn(() => new Promise<{ is: 'refused'; why: { is: 'noCommit' } }>((resolve) => { refuse = () => resolve({ is: 'refused', why: { is: 'noCommit' } }); }));
    const { desk } = deskOver([], { start });
    const takes = { ticket: 'T-5', repository: '/code/shop', project: '/code/shop' };
    desk.editBox(NEW_TASK, { text: 'Take ticket T-5 and do it.', takes });
    const pressed = desk.startBox(NEW_TASK, '/code/shop');
    await vi.waitFor(() => expect(start).toHaveBeenCalled());
    desk.openTask(NEW_TASK);
    expect(desk.read().boxes[NEW_TASK]!.takes).toBeNull();
    refuse();
    await pressed;
    expect(desk.read().boxes[NEW_TASK]).toMatchObject({ text: 'Take ticket T-5 and do it.', takes });
  });

  it('shows what is asked of the project it means now, whichever answers last', async () => {
    const answers = new Map<string, (preview: StartPreview) => void>();
    const { desk } = deskOver([], { preview: vi.fn(({ repositoryPath }: StartRequest) => new Promise<StartPreview>((resolve) => void answers.set(repositoryPath, resolve))) });
    desk.editBox(NEW_TASK, { text: 'fix login' });
    const both = [desk.previewBox(NEW_TASK, '/code/shop'), desk.previewBox(NEW_TASK, '/code/blog')];
    answers.get('/code/blog')!({ ...plannedStart, branch: 'of-blog' });
    answers.get('/code/shop')!({ ...plannedStart, branch: 'of-shop' });
    await Promise.all(both);
    expect(desk.read().boxes[NEW_TASK]!.preview).toMatchObject({ branch: 'of-blog' });
  });

  it('starts nothing twice, nor what a preview refuses', async () => {
    const { desk, link } = deskOver([], { preview: vi.fn(async () => ({ ...plannedStart, problem: { is: 'tooLong', most: 1, count: 2 } }) as const) });
    desk.editBox(NEW_TASK, { text: 'fix login' });
    await Promise.all([desk.startBox(NEW_TASK, '/code/shop'), desk.startBox(NEW_TASK, '/code/shop')]);
    expect(link.preview).toHaveBeenCalledOnce();
    expect(link.start).not.toHaveBeenCalled();
  });

  it('leaves a failed start in its row with the sentence, which a retry sends under the same id', async () => {
    const { desk, link, listed } = deskOver([], { start: vi.fn(async () => ({ is: 'failed', task: failedTask }) as const) });
    desk.openTask(NEW_TASK);
    desk.editBox(NEW_TASK, { text: 'fix login' });
    listed.tasks = [failedTask];
    await desk.startBox(NEW_TASK, '/code/shop');
    expect(desk.read().open).toBe('box-1');
    expect(boxOf(desk.read().boxes, 'box-1', failedTask).text).toBe('fix login');
    await desk.startBox('box-1', '/code/shop');
    expect(vi.mocked(link.start).mock.calls.map(([id, { message }]) => [id, message])).toEqual([['box-1', 'fix login'], ['box-1', 'fix login']]);
  });

  it('asks for the same branch and a terminal alone again after a failed start', async () => {
    const { desk, link, listed } = deskOver([], { start: vi.fn(async () => ({ is: 'failed', task: { ...failedTask, unsent: null } }) as const) });
    desk.openTask(NEW_TASK);
    desk.editBox(NEW_TASK, { text: 'look', goesOnWith: 'refs/heads/login', opensTerminalOnly: true });
    listed.tasks = [failedTask];
    await desk.startBox(NEW_TASK, '/code/shop');
    expect(desk.read().boxes[NEW_TASK]).toMatchObject({ text: '', goesOnWith: null, opensTerminalOnly: false });
    await desk.startBox('box-1', '/code/shop');
    const [first, again] = vi.mocked(link.start).mock.calls;
    expect(again).toEqual(first);
    await desk.takeOff('box-1');
    await desk.putBack('box-1');
    expect(desk.read().boxes['box-1']).toMatchObject({ text: 'look', opensTerminalOnly: true });
    await desk.takeOff('box-1');
    await desk.forget('box-1');
    expect(desk.read().boxes['box-1']).toBeUndefined();
  });

  it('moves no view when the person went to another task before the start answered', async () => {
    const { desk, link, listed } = deskOver([startedTask]);
    await desk.refresh();
    desk.openTask(NEW_TASK);
    desk.editBox(NEW_TASK, { text: 'more' });
    vi.mocked(link.start).mockImplementation(async (id) => {
      desk.openTask(startedTask.id);
      const task = { ...startedTask, id };
      listed.tasks = [startedTask, task];
      return { is: 'started', task };
    });
    await desk.startBox(NEW_TASK, '/code/shop');
    expect(desk.read().open).toBe(startedTask.id);
  });

  it.each([[[NEW_TASK]], [['first', NEW_TASK]]])('leaves the person in a new box they pressed for while the start before was on its way (%s)', async (presses) => {
    const { desk, link, listed } = deskOver([{ ...startedTask, id: 'first' }]);
    await desk.refresh();
    desk.openTask(NEW_TASK);
    desk.editBox(NEW_TASK, { text: 'fix the total' });
    vi.mocked(link.start).mockImplementation(async (id) => {
      const task = { ...startedTask, id };
      listed.tasks = [task];
      return { is: 'started', task };
    });
    const start = desk.startBox(NEW_TASK, '/code/shop');
    presses.forEach(desk.openTask);
    expect(desk.read().boxes[NEW_TASK]).toMatchObject({ text: '', isStarting: false });
    desk.editBox(NEW_TASK, { text: 'next' });
    expect(await start).toBe('box-1');
    expect(link.start).toHaveBeenCalledWith('box-1', expect.objectContaining({ message: 'fix the total' }), expect.anything());
    expect(desk.read().open).toBe(NEW_TASK);
    expect(Object.entries(desk.read().boxes).map(([key, { text }]) => [key, text])).toEqual([[NEW_TASK, 'next']]);
  });

  it('gives back the words of a start that was refused after the person pressed for a new box', async () => {
    const { desk } = deskOver([], { start: vi.fn(async () => ({ is: 'refused', why: { is: 'noCommit' } }) as const) });
    desk.openTask(NEW_TASK);
    desk.editBox(NEW_TASK, { text: 'fix the total' });
    const start = desk.startBox(NEW_TASK, '/code/shop');
    desk.openTask(NEW_TASK);
    desk.editBox(NEW_TASK, { text: 'next' });
    expect(await start).toBeNull();
    expect(Object.values(desk.read().boxes)).toMatchObject([{ id: 'box-1', text: 'fix the total\n\nnext', isStarting: false, refusal: { is: 'noCommit' } }]);
  });
});

describe('ending and taking off', () => {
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

  it('forgets a task only when asked to, and keeps the row when Rust is busy with it', async () => {
    const { desk, link } = deskOver([startedTask], { takeOff: vi.fn(async () => ({ is: 'refused', why: { is: 'busy' } }) as const) });
    await desk.refresh();
    desk.openTask(startedTask.id);
    void desk.takeOff(startedTask.id);
    expect(desk.read().open).toBe(NEW_TASK);
    const back = desk.putBack(startedTask.id);
    expect(desk.read()).toMatchObject({ takenOffAtMs: {}, open: startedTask.id });
    await back;
    expect(link.takeOff).not.toHaveBeenCalled();
    await desk.takeOff(startedTask.id);
    await desk.forget(startedTask.id);
    expect(desk.read()).toMatchObject({ takenOffAtMs: {}, refusal: { task: startedTask.id, why: { is: 'busy' } } });
  });

  it('opens the row under the one that left the list, or the one over the last', async () => {
    const [over, under] = [{ ...startedTask, id: 'over' }, { ...startedTask, id: 'under' }];
    const { desk } = deskOver([over, startedTask, under]);
    await desk.refresh();
    desk.keepLook({ order: [over.id, startedTask.id, 'of-another-app', under.id], root: '' });
    desk.openTask(startedTask.id);
    void desk.takeOff(startedTask.id);
    expect(desk.read().open).toBe(under.id);
    void desk.takeOff(under.id);
    expect(desk.read().open).toBe(over.id);
    void desk.takeOff(over.id);
    expect(desk.read().open).toBe(NEW_TASK);
  });

  it('opens the row next to it as the person sees the list, not as Monitor orders it', async () => {
    const [over, under] = [{ ...startedTask, id: 'over' }, { ...startedTask, id: 'under' }];
    const { desk } = deskOver([over, startedTask, under]);
    await desk.refresh();
    desk.keepLook({ order: [over.id, startedTask.id, under.id], root: '' });
    desk.sawRows([under.id, startedTask.id, over.id]);
    desk.openTask(startedTask.id);
    void desk.takeOff(startedTask.id);
    expect(desk.read().open).toBe(over.id);
  });

  it('goes on with what the list says after End, also where another read asked again meanwhile', async () => {
    const running = { ...startedTask, terminals: [claude] };
    const { desk, folders, listed, link } = deskOver([running], { end: vi.fn(async () => { listed.tasks = [{ ...startedTask, terminals: [{ ...claude, isRunning: false }] }]; return { is: 'done', value: { is: 'over', stillRun: 0 } } as const; }) });
    await desk.refresh();
    // The read after End is under way as Monitor's clock asks again.
    vi.mocked(link.list).mockImplementationOnce(async () => {
      queueMicrotask(() => void desk.refresh());
      await new Promise((go) => setTimeout(go));
      return { is: 'done', value: listed.tasks };
    });
    vi.mocked(link.list).mockImplementationOnce(() => new Promise(() => {}));
    expect(await desk.removeTask(running.id, WHOLE, asTold)).toBe('gone');
    expect(folders.tidy).toHaveBeenCalledOnce();
  });

  it('removes a task once its agent has ended and its folder is gone, and lets go of the rest only when nothing can be put back', async () => {
    const running = { ...startedTask, terminals: [claude] };
    const { desk, folders, listed, link } = deskOver([running], { end: vi.fn(async () => { listed.tasks = [{ ...startedTask, terminals: [{ ...claude, isRunning: false }] }]; return { is: 'done', value: { is: 'over', stillRun: 0 } } as const; }) });
    await desk.refresh();
    desk.openTask(running.id);
    expect(await desk.removeTask(running.id, WHOLE, asTold)).toBe('gone');
    expect(link.end).toHaveBeenCalledExactlyOnceWith(running.id);
    expect(folders.tidy).toHaveBeenCalledExactlyOnceWith(running.id);
    expect(desk.read()).toMatchObject({ takenOffAtMs: { [running.id]: 1000 }, open: NEW_TASK });
    await desk.putBack(running.id);
    expect(folders.bringBack).toHaveBeenCalledExactlyOnceWith(running.id);
    expect(desk.read()).toMatchObject({ takenOffAtMs: {}, removed: {}, open: running.id });
    expect(link.putBack, 'its line never went').not.toHaveBeenCalled();
    await desk.removeTask(running.id, { branchTip: null, leavesBranch: true }, asTold);
    await desk.forget(running.id);
    expect(folders.letGo).toHaveBeenCalledExactlyOnceWith(running.id, null);
    expect(link.takeOff).not.toHaveBeenCalled();
  });

  it('keeps the row of a task whose folder stays, or that could not go for good', async () => {
    const { desk, folders } = deskOver([RESTS]);
    await desk.refresh();
    folders.tidy.mockResolvedValueOnce(false);
    expect(await desk.removeTask(startedTask.id, WHOLE, asTold)).toBe('stays');
    expect(desk.read()).toMatchObject({ takenOffAtMs: {}, removed: {} });
    await desk.removeTask(startedTask.id, WHOLE, asTold);
    folders.letGo.mockResolvedValueOnce(false);
    await desk.forget(startedTask.id);
    expect(desk.read()).toMatchObject({ takenOffAtMs: {}, removed: {}, notDeleted: new Set([startedTask.id]) });
  });

  it('clears nothing away where more would go than the person was told of', async () => {
    const { desk, folders } = deskOver([RESTS]);
    await desk.refresh();
    expect(await desk.removeTask(startedTask.id, WHOLE, async () => false)).toBe('changed');
    expect(folders.tidy).not.toHaveBeenCalled();
    expect(desk.read()).toMatchObject({ takenOffAtMs: {}, removing: new Set() });
  });

  it('puts nothing back once the last of a task goes, and says so of the row', async () => {
    const { desk, folders } = deskOver([RESTS]);
    await desk.refresh();
    await desk.removeTask(startedTask.id, WHOLE, asTold);
    let isGone = (_did: boolean) => {};
    folders.letGo.mockImplementationOnce(() => new Promise((resolve) => { isGone = resolve; }));
    const forgets = desk.forget(startedTask.id);
    expect(desk.read().going.has(startedTask.id)).toBe(true);
    await desk.putBack(startedTask.id);
    expect(folders.bringBack).not.toHaveBeenCalled();
    expect(desk.read().takenOffAtMs[startedTask.id], 'it is not shown as saved').toBeDefined();
    isGone(true);
    await forgets;
    expect(desk.read().going.size).toBe(0);
  });

  it('takes the kept line away at the press, and writes it back only after that', async () => {
    const calls: string[] = [];
    let isRemoved = () => {};
    const setAside = vi.fn(() => { calls.push('set aside'); return new Promise<Told<null>>((resolve) => { isRemoved = () => resolve({ is: 'done', value: null }); }); });
    const putBack = vi.fn(async () => { calls.push('put back'); return { is: 'done', value: null } as const; });
    const { desk } = deskOver([startedTask], { setAside, putBack });
    await desk.refresh();
    const pressed = [desk.takeOff(startedTask.id), desk.putBack(startedTask.id)];
    await vi.waitFor(() => expect(setAside).toHaveBeenCalledExactlyOnceWith(startedTask.id));
    expect(calls).toEqual(['set aside']);
    isRemoved();
    await Promise.all(pressed);
    expect(calls).toEqual(['set aside', 'put back']);
  });

  it('keeps the row and says why when its line cannot be removed', async () => {
    const why = { is: 'lineStays', reason: 'read-only' } as const;
    const { desk } = deskOver([startedTask], { setAside: vi.fn(async () => ({ is: 'refused', why }) as const) });
    await desk.refresh();
    await desk.takeOff(startedTask.id);
    expect(desk.read()).toMatchObject({ takenOffAtMs: {}, refusal: { task: startedTask.id, why } });
  });

  it('keeps the way back of a removed task while another screen is shown, and forgets the task once its time is over', async () => {
    vi.useFakeTimers();
    try {
      const { desk, link } = deskOver([startedTask]);
      await desk.refresh();
      await desk.takeOff(startedTask.id);
      void desk.leave();
      await vi.advanceTimersByTimeAsync(PUT_BACK_WITHIN_MS - 1000);
      expect(link.takeOff).not.toHaveBeenCalled();
      await desk.putBack(startedTask.id);
      await vi.advanceTimersByTimeAsync(PUT_BACK_WITHIN_MS);
      expect(link.takeOff).not.toHaveBeenCalled();
      await desk.takeOff(startedTask.id);
      void desk.leave();
      await vi.advanceTimersByTimeAsync(PUT_BACK_WITHIN_MS);
      expect(link.takeOff).toHaveBeenCalledExactlyOnceWith(startedTask.id);
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells that a task is forgotten once Rust forgot it, and not where it stays', async () => {
    const takeOff = vi.fn<StartedWorkLink['takeOff']>(async () => ({ is: 'refused', why: { is: 'busy' } }));
    const link = scriptedStartedWork({ list: async () => ({ is: 'done', value: [{ ...startedTask, terminals: [] }] }), takeOff });
    const onForgotten = vi.fn();
    const desk = createWorkDesk({ folders: quietFolders, link, open: vi.fn(), end: vi.fn(), runsProgram: vi.fn(), now: () => 0, newId: () => 'box', asksReport: () => true, writesTicket: () => false, onForgotten });
    await desk.forget(startedTask.id);
    expect(onForgotten).not.toHaveBeenCalled();
    takeOff.mockResolvedValue({ is: 'done', value: null });
    await desk.takeOff(startedTask.id);
    expect(onForgotten).not.toHaveBeenCalled();
    await desk.forget(startedTask.id);
    expect(onForgotten).toHaveBeenCalledExactlyOnceWith(startedTask.id);
  });

  it('still says why a task stayed on the list once that task is opened', async () => {
    const why = { is: 'lineStays', reason: 'read-only' } as const;
    const { desk } = deskOver([startedTask], { takeOff: vi.fn(async () => ({ is: 'refused', why }) as const) });
    await desk.refresh();
    await desk.takeOff(startedTask.id);
    await desk.forget(startedTask.id);
    desk.openTask(startedTask.id);
    expect(desk.read().refusal).toEqual({ task: startedTask.id, why });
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
});

it('leaves Continue to the stage where the agent ended, whatever plain terminal stands beside it', () => {
  const ended: StartedTask = { ...startedTask, canContinue: true, terminals: [{ ...claude, isRunning: false, agent: null }, shell] };
  expect(canGoOn(ended)).toBe(true);
  expect(canGoOn({ ...ended, terminals: [] })).toBe(true);
  expect(canGoOn({ ...ended, canContinue: false })).toBe(false);
});

it('stands the first terminal large where the person asked for a terminal alone, and goes on with no agent there', () => {
  const second: TaskTerminal = { ...shell, id: 's2' };
  const alone = { ...startedTask, isWithoutAgent: true, canContinue: true, terminals: [shell, second] };
  expect(stageTerminalOf(alone)).toBe(shell);
  expect(plainTerminalsOf(alone)).toEqual([second]);
  expect(canGoOn(alone)).toBe(false);
  expect(stageTerminalOf({ ...alone, isWithoutAgent: false })).toBeNull();
  expect(stageTerminalOf({ ...alone, terminals: [] })).toBeNull();
  // An agent opened there since has the place.
  expect(stageTerminalOf({ ...alone, terminals: [shell, claude] })).toBe(claude);
});
