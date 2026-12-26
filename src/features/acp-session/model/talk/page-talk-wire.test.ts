import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LeftRunning } from '@/shared/contract/task-asks';
import { invokeOf, type OperationFakes } from '@/tests/helpers/fake-operations';

import { pageTalkWire } from './page-talk-wire';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke, isTauri: () => true }));

const answers = (talk_left_running: OperationFakes['talk_left_running']) => invoke.mockImplementation(invokeOf({ talk_left_running }));

afterEach(() => invoke.mockReset());

describe('what an agent of a panel left running', () => {
  it('is what Rust found under its terminal', async () => {
    const found: LeftRunning = { kind: 'commands', names: ['vite'] };
    answers(({ terminal }) => (terminal === 't-1' ? found : { kind: 'nothing' }));
    expect(await pageTalkWire.leftRunning('t-1')).toEqual(found);
  });

  it('is not known where the question fails, which is no word that nothing runs', async () => {
    answers(() => Promise.reject(new Error('the bridge broke')));
    expect(await pageTalkWire.leftRunning('t-1')).toEqual({ kind: 'not-known' });
  });
});
