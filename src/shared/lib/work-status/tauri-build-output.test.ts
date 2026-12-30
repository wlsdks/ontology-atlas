import { beforeEach, expect, test, vi } from 'vitest';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke, Channel: class {} }));

import { clearBuildOutput } from './tauri-build-output';

const PRESS = { repositoryPath: '/shop', step: 'whole-profile', readingId: '7-1' } as const;
const OFFER = { act: 'build_output_clear', id: 'offer', shown: { clearId: '7-2', worktreeIds: ['main'] } };
const STOPPED = { kind: 'not-done', failure: { code: 'build-output-stopped', class: 'not-now', retry: { kind: 'ask' } } };
const sent = () => invoke.mock.calls.map(([name, input]) => [name, (input as { ask?: string }).ask ?? input]);

beforeEach(() => invoke.mockReset());

test('a clear names the reading it was pressed by', async () => {
  invoke.mockResolvedValueOnce(OFFER).mockResolvedValueOnce([STOPPED]);
  await clearBuildOutput(PRESS);
  expect(invoke.mock.calls[0]).toEqual(['build_output_clear', { ask: 'offer', input: { ...PRESS, worktreeIds: null } }]);
});

test('a clear stopped while its folders are looked for is never pressed', async () => {
  const stop = new AbortController();
  invoke.mockImplementationOnce(async () => { stop.abort(); return OFFER; });
  await expect(clearBuildOutput({ ...PRESS, signal: stop.signal })).resolves.toMatchObject({ kind: 'failed', failure: { code: 'build-output-stopped' } });
  expect(sent()).toEqual([['build_output_clear', 'offer']]);
});

test('a stop after the press names that clear, and none is sent once it is over', async () => {
  const stop = new AbortController();
  let end = (_: unknown) => {};
  invoke.mockResolvedValueOnce({ ...OFFER, id: 'second' }).mockImplementationOnce(() => new Promise((done) => { end = done; })).mockResolvedValue(null);
  const clear = clearBuildOutput({ ...PRESS, signal: stop.signal });
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  stop.abort();
  expect(sent().at(-1)).toEqual(['build_output_stop', { clearId: '7-2' }]);
  end([STOPPED]);
  await expect(clear).resolves.toEqual({ kind: 'ok', value: [STOPPED] });

  const late = new AbortController();
  invoke.mockReset();
  invoke.mockResolvedValueOnce({ ...OFFER, id: 'third' }).mockResolvedValueOnce([STOPPED]);
  await clearBuildOutput({ ...PRESS, signal: late.signal });
  late.abort();
  expect(invoke).toHaveBeenCalledTimes(2);
});
