import { expect, it, vi } from 'vitest';

import type { offerAndPress } from '@/shared/lib/atlas-client/act';

import { createTaskFolders } from './task-folders';

const pressing = (answer: unknown) => vi.fn(async () => answer) as unknown as typeof offerAndPress;
const done = (did: unknown) => ({ kind: 'ok', value: [{ kind: 'done', did }] });
const changed = { code: 'task-folder-stays', class: 'changed', retry: { kind: 'never' } };

it('tells a press from its start until the list has read what came of it', async () => {
  const seen: (string | undefined)[] = [];
  const folders = createTaskFolders({ press: pressing(done({ kind: 'whole' })), refresh: async () => void seen.push(folders.read().get('t')?.is) });
  const tidying = folders.tidy('t');
  expect(folders.read().get('t')).toEqual({ is: 'tidies' });
  folders.forget('t');
  expect(folders.read().get('t'), 'a press that runs is not forgotten').toEqual({ is: 'tidies' });
  await tidying;
  expect(seen).toEqual(['tidies']);
  expect(folders.read().has('t')).toBe(false);
});

it.each([
  [done({ kind: 'left-on-disk', folder: '/a' }), { is: 'leftOnDisk', folder: '/a' }],
  [done({ kind: 'files-held', files: 2 }), { is: 'filesHeld', files: 2 }],
  [{ kind: 'ok', value: [{ kind: 'not-done', failure: changed }] }, { is: 'failed', failure: changed }],
  [{ kind: 'failed', failure: changed }, { is: 'failed', failure: changed }],
  [{ kind: 'ok', value: [{ kind: 'unknown' }] }, { is: 'unknown' }],
  [{ kind: 'unknown' }, { is: 'unknown' }],
])('says what is left of a press that did not end whole: %j', async (answer, said) => {
  const folders = createTaskFolders({ press: pressing(answer), refresh: async () => {} });
  await folders.bringBack('t');
  expect(folders.read().get('t')).toEqual(said);
  folders.forget('t');
  expect(folders.read().has('t')).toBe(false);
});

it('presses once however often it is pressed, and each task for itself', async () => {
  const press = pressing(done({ kind: 'whole' }));
  const folders = createTaskFolders({ press, refresh: async () => {} });
  await Promise.all([folders.tidy('t'), folders.tidy('t'), folders.bringBack('t'), folders.tidy('u')]);
  expect(vi.mocked(press).mock.calls).toEqual([['task_folder_tidy', { task: 't' }], ['task_folder_tidy', { task: 'u' }]]);
});
