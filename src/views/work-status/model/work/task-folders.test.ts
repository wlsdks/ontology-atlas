import { expect, it, vi } from 'vitest';

import { createTaskFolders, type pressFolder } from './task-folders';

type Answer = Awaited<ReturnType<(typeof pressFolder)[keyof typeof pressFolder]>>;
type Did = Extract<Extract<Answer, { kind: 'ok' }>['value'][number], { kind: 'done' }>['did'];

const pressing = (answer: Answer) => ({ tidy: vi.fn(async (_task: string) => answer), bringBack: vi.fn(async (_task: string) => answer), letGo: vi.fn(async (_task: string, _branchTip: string | null) => answer) });
const done = (did: Did) => ({ kind: 'ok', value: [{ kind: 'done', did }] }) as Answer;
const changed = { code: 'task-folder-stays', class: 'changed', retry: { kind: 'never' }, requestId: 'r' } as const;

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

it.each<[Answer, object]>([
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
  expect(press.tidy.mock.calls).toEqual([['t'], ['u']]);
  expect(press.bringBack).not.toHaveBeenCalled();
});

it('says of a task that could not leave the list that the rest is gone', async () => {
  const folders = createTaskFolders({ press: pressing(done('still-listed')), refresh: async () => {} });
  expect(await folders.letGo('t', 'a1')).toBe(false);
  expect(folders.read().get('t')).toEqual({ is: 'stillListed' });
  expect(await createTaskFolders({ press: pressing(done('whole')), refresh: async () => {} }).letGo('t', 'a1')).toBe(true);
});
