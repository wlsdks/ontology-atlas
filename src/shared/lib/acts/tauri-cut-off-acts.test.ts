import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { invokeOf } from '@/tests/helpers/fake-operations';
import { createCutOffActs, type CutOffAct } from './tauri-cut-off-acts';

const native = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn(() => true) }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), ...native }));

const ONE: CutOffAct = { id: 'o1', n: 0, act: 'work_status_cleanup', atMs: 5, on: 'feat/x', isOfANewerAtlas: false, inOpenFolder: null, inCodeFolder: null };
const NOWHERE = { openFolder: null, codeFolder: null };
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
  await vi.waitFor(() => expect(acts.read()).toEqual({ status: 'ready', rows: [ONE, OTHER], project: NOWHERE }));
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
  expect(acts.read()).toEqual({ status: 'ready', rows: [ONE, OTHER], project: NOWHERE });
  now.takes = true;
  await acts.dismiss(ONE);
  expect(dismissed).toHaveBeenLastCalledWith({ id: 'o1', n: 0 });
  expect(acts.read()).toEqual({ status: 'ready', rows: [OTHER], project: NOWHERE });
});

it('tells the rows against the project that is open now, never by the late answer for another', async () => {
  const answers = new Map<string | null, (rows: CutOffAct[]) => void>();
  native.invoke.mockImplementation(invokeOf({ acts_cut_off: ({ codeFolder }) => new Promise((resolve) => answers.set(codeFolder ?? null, resolve)) }));
  const acts = createCutOffActs();
  acts.subscribe(() => {});
  const [shop, mail] = ['/shop', '/mail'].map((codeFolder) => ({ openFolder: null, codeFolder }));
  acts.lookFrom(shop!);
  acts.lookFrom({ ...shop! });
  acts.lookFrom(mail!);
  await vi.waitFor(() => expect(answers.size).toBe(3));
  expect(native.invoke).toHaveBeenCalledTimes(3);
  const here = { ...ONE, inCodeFolder: true };
  answers.get('/mail')!([here]);
  await vi.waitFor(() => expect(acts.read()).toEqual({ status: 'ready', rows: [here], project: mail }));
  answers.get('/shop')!([OTHER]);
  answers.get(null)!([OTHER]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(acts.read()).toEqual({ status: 'ready', rows: [here], project: mail });
});

it('has none on the website', () => {
  native.isTauri.mockReturnValue(false);
  const acts = createCutOffActs();
  acts.subscribe(() => {});
  expect(acts.read()).toEqual({ status: 'ready', rows: [], project: NOWHERE });
});
