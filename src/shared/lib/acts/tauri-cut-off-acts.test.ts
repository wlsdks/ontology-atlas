import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { invokeOf } from '@/tests/helpers/fake-operations';
import { createCutOffActs, type CutOffAct } from './tauri-cut-off-acts';

const native = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn(() => true) }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), ...native }));

const ONE: CutOffAct = { id: 'o1', n: 0, act: 'work_status_cleanup', atMs: 5, on: 'feat/x', isOfANewerAtlas: false };
const OTHER: CutOffAct = { ...ONE, n: 1, on: 'feat/y' };

/** The log answers once `ready`, and takes a dismissal only while `takes`. */
function log({ ready = true, takes = true } = {}) {
  const now = { ready, takes };
  const reads = vi.fn();
  const dismissed = vi.fn();
  native.invoke.mockImplementation((name: string, args: unknown) => {
    if (name === 'acts_cut_off_dismiss') {
      dismissed(args);
      return now.takes ? Promise.resolve(null) : Promise.reject(new Error('act-log-write'));
    }
    reads();
    return now.ready ? invokeOf({ acts_cut_off: () => [ONE, OTHER] })(name, args) : Promise.reject({ code: 'act-log-busy', class: 'busy', retry: { kind: 'now' } });
  });
  return { now, reads, dismissed };
}

beforeEach(() => native.isTauri.mockReturnValue(true));
afterEach(() => vi.clearAllMocks());

it('reads the log once, for whoever looks', async () => {
  const { reads } = log();
  const acts = createCutOffActs();
  expect(acts.read()).toEqual({ status: 'pending' });
  acts.subscribe(() => {});
  acts.subscribe(() => {})();
  await vi.waitFor(() => expect(acts.read()).toEqual({ status: 'ready', rows: [ONE, OTHER] }));
  acts.subscribe(() => {});
  expect(reads).toHaveBeenCalledOnce();
});

it('says that it could not be read, and reads it again for the next', async () => {
  const { now } = log({ ready: false });
  const acts = createCutOffActs();
  acts.subscribe(() => {})();
  await vi.waitFor(() => expect(acts.read()).toEqual({ status: 'failed' }));
  now.ready = true;
  acts.subscribe(() => {});
  await vi.waitFor(() => expect(acts.read().status).toBe('ready'));
});

it('takes a row off once the log has it, and keeps it otherwise', async () => {
  const { now, dismissed } = log({ takes: false });
  const acts = createCutOffActs();
  acts.subscribe(() => {});
  await vi.waitFor(() => expect(acts.read().status).toBe('ready'));
  await expect(acts.dismiss(ONE)).rejects.toThrow();
  expect(acts.read()).toEqual({ status: 'ready', rows: [ONE, OTHER] });
  now.takes = true;
  await acts.dismiss(ONE);
  expect(dismissed).toHaveBeenLastCalledWith({ id: 'o1', n: 0 });
  expect(acts.read()).toEqual({ status: 'ready', rows: [OTHER] });
});

it('has none on the website', () => {
  native.isTauri.mockReturnValue(false);
  const acts = createCutOffActs();
  acts.subscribe(() => {});
  expect(acts.read()).toEqual({ status: 'ready', rows: [] });
});
