import { describe, expect, it, vi } from 'vitest';

import { plannedStart, startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask, StartedWorkLink, StartPreview, StartRequest } from '@/shared/lib/started-work/started-work-link';

import { boxOf, NEW_TASK, ticketOf } from './start-boxes';
import { deskOver } from './work-desk.fixture';

describe('starting from the box', () => {
  const failedTask: StartedTask = { ...startedTask, id: 'box-1', phase: { is: 'failed', ended: 'failed', said: ['fatal: no'], left: { folder: null, branch: null } }, terminals: [], unsent: 'fix login' };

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
