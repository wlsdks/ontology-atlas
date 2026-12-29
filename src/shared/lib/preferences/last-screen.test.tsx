import { beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

const nextRun = async () => {
  vi.resetModules();
  return import('./last-screen');
};

it('answers the screen the last run ended on, for its own folder and once', async () => {
  (await nextRun()).noteScreen('/shop', 'git');
  const run = await nextRun();
  run.noteScreen('/shop', 'map');
  expect(run.takeScreenLeft('/shop')).toBe('git');
  expect(run.takeScreenLeft('/shop')).toBeNull();
});

it('answers nothing for another folder or for what is no such record', async () => {
  (await nextRun()).noteScreen('/shop', 'git');
  expect((await nextRun()).takeScreenLeft('/bakery')).toBeNull();
  localStorage.setItem('ontology-atlas:last-screen:v1', '{"root":"/shop"}');
  expect((await nextRun()).takeScreenLeft('/shop')).toBeNull();
  localStorage.setItem('ontology-atlas:last-screen:v1', 'not json');
  expect((await nextRun()).takeScreenLeft('/shop')).toBeNull();
});
