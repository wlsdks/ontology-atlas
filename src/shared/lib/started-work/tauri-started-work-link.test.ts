import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ invoke: vi.fn(), tauri: true }));

vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, isTauri: () => native.tauri }));

import type { StartedWorkChangesOutput } from '@/shared/contract/work-changes';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { plannedStart, startedTask } from './started-work.fixture';
import { startedWorkChanges, startedWorkLink } from './tauri-started-work-link';

const request = { repositoryPath: '/code/shop', message: 'fix login', branch: null };
const size = { cols: 80, rows: 24 };

describe('startedWorkLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    native.tauri = true;
  });

  it('gives each command what it takes and hands its answer on', async () => {
    native.invoke.mockResolvedValueOnce(plannedStart);
    await expect(startedWorkLink.preview(request)).resolves.toBe(plannedStart);
    await startedWorkLink.start(startedTask.id, { ...request, account: 'computer' }, size);
    await startedWorkLink.list();
    await startedWorkLink.lost();
    await startedWorkLink.rename(startedTask.id, 'Login');
    await startedWorkLink.continueTask(startedTask.id, size);
    await startedWorkLink.openTerminal(startedTask.id, size);
    await startedWorkLink.end(startedTask.id);
    await startedWorkLink.repickAccount(startedTask.id, 'Choose');
    await startedWorkLink.setAside(startedTask.id);
    await startedWorkLink.putBack(startedTask.id);
    await startedWorkLink.takeOff(startedTask.id);
    const task = startedTask.id;
    expect(native.invoke.mock.calls).toEqual([
      ['started_work_preview', request],
      ['started_work_start', { task, ...request, account: 'computer', ...size }],
      ['started_work_list', {}],
      ['started_work_lost', {}],
      ['started_work_rename', { task, name: 'Login' }],
      ['started_work_continue', { task, ...size }],
      ['started_work_open_terminal', { task, ...size }],
      ['started_work_end', { task }],
      ['started_work_repick_account', { task, dialogTitle: 'Choose' }],
      ['started_work_set_aside', { task }],
      ['started_work_put_back', { task }],
      ['started_work_take_off', { task }],
    ]);
  });

  it('sends word of the report only where the box showed its sentence', async () => {
    await startedWorkLink.preview({ ...request, asksReport: true });
    await startedWorkLink.start(startedTask.id, { ...request, asksReport: true }, size);
    expect(native.invoke.mock.calls).toEqual([
      ['started_work_preview', { ...request, asksReport: true }],
      ['started_work_start', { task: startedTask.id, ...request, asksReport: true, ...size }],
    ]);
  });

  it('asks for the changes of the tasks and hands the answer on', async () => {
    const answer: StartedWorkChangesOutput = { kind: 'read', tasks: [], map: 'read' };
    const asked = vi.fn(() => answer);
    native.invoke.mockImplementation(invokeOf({ started_work_changes: asked }));
    const map = { openId: 1, revision: 3, look: 0 };
    await expect(startedWorkChanges('/code/shop', map)).resolves.toEqual({ kind: 'ok', value: answer });
    expect(asked).toHaveBeenCalledWith({ repositoryPath: '/code/shop', map });
  });

  it('answers outside the app that no work starts here', async () => {
    native.tauri = false;
    const refused = { is: 'refused', why: { is: 'notSupportedHere' } };
    await expect(startedWorkLink.start(startedTask.id, request, size)).resolves.toEqual(refused);
    await expect(startedWorkLink.list()).resolves.toEqual(refused);
    expect(native.invoke).not.toHaveBeenCalled();
  });
});
