import { describe, expect, it, vi } from 'vitest';

import { scriptedStartedWork, startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask, StartedWorkLink, Told } from '@/shared/lib/started-work/started-work-link';

import { PUT_BACK_WITHIN_MS } from './off-the-list';
import { quietFolders } from './project-desk.fixture';
import { NEW_TASK } from './start-boxes';
import { createWorkDesk } from './work-desk';
import { claude, deskOver } from './work-desk.fixture';

const WHOLE = { branchTip: 'a1b2', leavesBranch: false };
const asTold = async () => true;
const RESTS: StartedTask = { ...startedTask, terminals: [] };

describe('taking off the list', () => {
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
});
