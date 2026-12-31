import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ invoke: vi.fn(), tauri: true }));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke,
  isTauri: () => native.tauri,
  Channel: class {
    onmessage: (step: unknown) => void;
    constructor(onmessage: (step: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));

import type { NewTaskSettingsOutput } from '@/shared/contract/new-tasks';
import type { StartedWorkChangesOutput } from '@/shared/contract/work-changes';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { plannedStart, startedTask } from './started-work.fixture';
import {
  keepNewTaskSetting, newTaskSettings, pickNewTaskPlace, projectsWithNewTaskSettings, showNewTaskSettingsFile, startedWorkAtPlace, startedWorkChanges, startedWorkLink, startedWorkPlaces, startNewTaskSettingsOver,
} from './tauri-started-work-link';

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
    await startedWorkLink.continueTask(startedTask.id, 'And the tests', size);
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
      ['started_work_continue', { task, message: 'And the tests', ...size }],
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
    await startedWorkLink.start(startedTask.id, { ...request, asksReport: true, ticket: { is: 'written', asked: 'as typed' } }, size);
    expect(native.invoke.mock.calls).toEqual([
      ['started_work_preview', { ...request, asksReport: true }],
      ['started_work_start', { task: startedTask.id, ...request, asksReport: true, ticket: { is: 'written', asked: 'as typed' }, ...size }],
    ]);
  });

  it('sends what the person picked for one task alone', async () => {
    const own = { startsFrom: { kind: 'automatic' }, place: { kind: 'picked', id: 'p1' } } as const;
    await startedWorkLink.preview({ ...request, ...own });
    await startedWorkLink.start(startedTask.id, { ...request, ...own }, size);
    expect(native.invoke.mock.calls).toEqual([
      ['started_work_preview', { ...request, ...own }],
      ['started_work_start', { task: startedTask.id, ...request, ...own, ...size }],
    ]);
  });

  it('names the model and the version of one task, and goes on with the folder\'s rules where asked', async () => {
    const own = { model: 'opus', rules: { kind: 'version', number: 2 } } as const;
    await startedWorkLink.start(startedTask.id, { ...request, ...own }, size);
    await startedWorkLink.continueTask(startedTask.id, '', size, true);
    expect(native.invoke.mock.calls).toEqual([
      ['started_work_start', { task: startedTask.id, ...request, ...own, ...size }],
      ['started_work_continue', { task: startedTask.id, message: '', withTheFoldersRules: true, ...size }],
    ]);
  });

  it('reads what new tasks start with, keeps one setting, and has a folder picked', async () => {
    const answer: NewTaskSettingsOutput = { kind: 'unread', why: 'not-granted' };
    const picked = { is: 'done', value: { id: 'p1', folder: '/trees' } };
    const asked = vi.fn(() => ({ shown: null }));
    native.invoke.mockImplementation(invokeOf(
      {
        new_task_settings: () => answer,
        new_task_settings_projects: ({ repositoryPaths }) => ({ repositoryPaths: repositoryPaths.slice(1) }),
        new_task_setting_keep: { offer: asked, press: () => [{ kind: 'done', did: { undo: 'u1' } }] },
        new_task_settings_start_over: { offer: () => ({ shown: null }), press: () => [{ kind: 'done', did: { isSetAside: true } }] },
      },
      (command) => (command === 'new_task_place_pick' ? picked : true),
    ));
    await expect(newTaskSettings('/code/shop')).resolves.toEqual({ kind: 'ok', value: answer });
    await expect(projectsWithNewTaskSettings(['/a', '/b'])).resolves.toEqual({ kind: 'ok', value: { repositoryPaths: ['/b'] } });
    const setting = { kind: 'prefix', to: 'fix/' } as const;
    await keepNewTaskSetting('/code/shop', setting);
    expect(asked).toHaveBeenCalledWith({ repositoryPath: '/code/shop', setting });
    await expect(startNewTaskSettingsOver()).resolves.toEqual({ kind: 'ok', value: [{ kind: 'done', did: { isSetAside: true } }] });
    await expect(pickNewTaskPlace('/code/shop', 'Choose')).resolves.toEqual(picked);
    expect(native.invoke).toHaveBeenLastCalledWith('new_task_place_pick', { repositoryPath: '/code/shop', dialogTitle: 'Choose' });
    await expect(showNewTaskSettingsFile()).resolves.toBe(true);
    native.tauri = false;
    await expect(showNewTaskSettingsFile()).resolves.toBe(false);
  });

  it('asks for the changes of the tasks and hands the answer on', async () => {
    const answer: StartedWorkChangesOutput = { kind: 'read', tasks: [], map: 'read' };
    const asked = vi.fn(() => answer);
    native.invoke.mockImplementation(invokeOf({ started_work_changes: asked }));
    const map = { openId: 1, revision: 3, look: 0 };
    await expect(startedWorkChanges('/code/shop', map)).resolves.toEqual({ kind: 'ok', value: answer });
    expect(asked).toHaveBeenCalledWith({ repositoryPath: '/code/shop', map });
  });

  it('asks about a place before a task begins there', async () => {
    const places = vi.fn(() => ({ kind: 'read' as const, places: [{ slug: 'capabilities/pay', folder: 'src/pay' }] }));
    const there = vi.fn(() => ({ kind: 'read' as const, folder: 'src/pay', now: { tasks: [], untold: 1 } }));
    native.invoke.mockImplementation(invokeOf({ started_work_places: places, started_work_at_place: there }));
    const map = { openId: 1, revision: 3, look: 0 };
    await expect(startedWorkPlaces('/code/shop', map, ['capabilities/pay'])).resolves.toMatchObject({ kind: 'ok', value: { places: [{ folder: 'src/pay' }] } });
    expect(places).toHaveBeenCalledWith({ repositoryPath: '/code/shop', map, concepts: ['capabilities/pay'] });
    await expect(startedWorkAtPlace('/code/shop', map, 'capabilities/pay')).resolves.toMatchObject({ kind: 'ok', value: { now: { untold: 1 } } });
    expect(there).toHaveBeenCalledWith({ repositoryPath: '/code/shop', map, concept: 'capabilities/pay' });
  });

  it('answers outside the app that no work starts here', async () => {
    native.tauri = false;
    const refused = { is: 'refused', why: { is: 'notSupportedHere' } };
    await expect(startedWorkLink.start(startedTask.id, request, size)).resolves.toEqual(refused);
    await expect(startedWorkLink.list()).resolves.toEqual(refused);
    expect(native.invoke).not.toHaveBeenCalled();
  });
});
