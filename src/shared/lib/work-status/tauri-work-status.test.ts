import { afterEach, describe, expect, it, vi } from 'vitest';
import { invokeOf, type ActFake } from '@/tests/helpers/fake-operations';
import {
  pauseFilePulse,
  readAgentSessions,
  readCommandLine,
  readFilePulse,
  readLoad,
  readStepTrail,
  setFilePulseRead,
  setLoadRead,
  setSessionNamesRead,
  setStepsRead,
  stopServer,
} from './tauri-work-status';
import { readField, readFieldLights, readFieldNames } from './tauri-work-status-field';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn(), Channel: class { onmessage: unknown = null; } }));
vi.mock('@tauri-apps/api/core', () => tauri);

describe('Work status bridge', () => {
  afterEach(() => {
    tauri.invoke.mockReset();
    tauri.isTauri.mockReset();
  });

  it('asks nothing in the web build and answers that there is nothing to read', async () => {
    tauri.isTauri.mockReturnValue(false);
    const nothing = { kind: 'ok', value: null };
    expect(await readAgentSessions('/repo', null)).toEqual(nothing);
    expect(await readFilePulse('/repo', ['a'])).toEqual(nothing);
    expect(await readLoad('/repo')).toEqual(nothing);
    await setSessionNamesRead(true);
    await setFilePulseRead(true);
    await pauseFilePulse();
    await setLoadRead(true);
    await setStepsRead(true);
    expect(await readCommandLine('git push origin HEAD')).toEqual(nothing);
    expect(await readStepTrail('/repo', null)).toEqual(nothing);
    expect(await readField('/repo', [], 100, 100)).toEqual(nothing);
    expect(await readFieldNames('/repo', 1, 0)).toEqual(nothing);
    expect(await readFieldLights('/repo', 1, null)).toEqual(nothing);
    expect(tauri.invoke).not.toHaveBeenCalled();
  });

  it('sends each new command only its switch, the repository, worktree ids and at most 64 session pids', async () => {
    tauri.isTauri.mockReturnValue(true);
    tauri.invoke.mockResolvedValue(null);
    await readFilePulse('/repo', ['a', 'b']);
    await pauseFilePulse();
    await setFilePulseRead(false);
    const pids = Array.from({ length: 70 }, (_, index) => 100 + index);
    await readLoad('/repo', pids);
    await setLoadRead(false);
    await setSessionNamesRead(false);
    expect(tauri.invoke.mock.calls).toEqual([
      ['work_status_file_pulse', { repositoryPath: '/repo', worktreeIds: ['a', 'b'] }],
      ['work_status_pause_file_pulse'],
      ['work_status_set_file_pulse', { on: false }],
      ['work_status_load', { repositoryPath: '/repo', sessionPids: pids.slice(0, 64) }],
      ['work_status_set_load', { of: 'work', on: false }],
      ['work_status_set_session_names', { on: false }],
    ]);
  });

  it('sends each Monitor read the arguments Rust names, whole px', async () => {
    tauri.isTauri.mockReturnValue(true);
    tauri.invoke.mockResolvedValue(null);
    await readStepTrail('/repo', null);
    await readField('/repo', ['main'], 587.6, 574.2);
    await readFieldNames('/repo', 3, 4);
    await readFieldLights('/repo', 3, 7);
    expect(tauri.invoke.mock.calls).toEqual([
      ['work_status_step_trail', { repositoryPath: '/repo', since: null }],
      ['work_status_field', { repositoryPath: '/repo', worktreeIds: ['main'], width: 588, height: 574 }],
      ['work_status_field_names', { repositoryPath: '/repo', generation: 3, dot: 4 }],
      ['work_status_field_lights', { repositoryPath: '/repo', generation: 3, since: 7 }],
    ]);
  });

  it('offers the server its row showed, presses once, and tells what was not sent from what nobody knows', async () => {
    const shown = { pid: 22, startSecond: 41, ports: [5173], sessionPid: 20 };
    const refusal = { code: 'server-changed', class: 'changed', retry: { kind: 'never' } } as const;
    const asked = vi.fn();
    const stops = async (fake: Partial<ActFake<'server_stop'>>) => {
      const act: ActFake<'server_stop'> = { offer: input => (asked(input), { shown: null }), press: () => [], ...fake };
      tauri.invoke.mockImplementation(invokeOf({ server_stop: act }));
      return stopServer('/repo', shown);
    };
    expect(await stops({ press: () => [{ kind: 'done', did: { kind: 'still-running', ports: [5173] } }] })).toEqual({ kind: 'still-running', ports: [5173] });
    expect(asked.mock.calls).toEqual([[{ repositoryPath: '/repo', ...shown }]]);
    expect(await stops({ offer: () => ({ refused: refusal }) })).toEqual({ kind: 'not-stopped', code: 'server-changed' });
    expect(await stops({ press: () => [{ kind: 'not-done', failure: refusal }] })).toEqual({ kind: 'not-stopped', code: 'server-changed' });
    expect(await stops({ press: () => [{ kind: 'unknown' }] })).toEqual({ kind: 'unknown' });
    expect(await stops({ press: () => Promise.reject(new Error('lost')) })).toEqual({ kind: 'unknown' });
  });

  it('sends the steps switch, a command to reduce, and step starts only for the session pids sent', async () => {
    tauri.isTauri.mockReturnValue(true);
    tauri.invoke.mockResolvedValue(null);
    await setStepsRead(false);
    await readCommandLine('git push origin HEAD');
    const pids = Array.from({ length: 70 }, (_, index) => 100 + index);
    await readLoad('/repo', pids, { 100: 1_700_000_000_000, 169: 5, 7: 9, 101: 1.5 });
    expect(tauri.invoke.mock.calls).toEqual([
      ['work_status_set_steps_read', { on: false }],
      ['work_status_command_line', { command: 'git push origin HEAD' }],
      ['work_status_load', { repositoryPath: '/repo', sessionPids: pids.slice(0, 64), stepStartsMs: { 100: 1_700_000_000_000 } }],
    ]);
  });

  it('sends the held read serial only as a plain non-negative integer', async () => {
    tauri.isTauri.mockReturnValue(true);
    tauri.invoke.mockResolvedValue(null);
    for (const held of [7, null, -1, 1.5, Number.NaN, 2 ** 60]) await readAgentSessions('/repo', held);
    expect(tauri.invoke.mock.calls.map(([, args]) => args.readSerial)).toEqual([7, null, null, null, null, null]);
    expect(tauri.invoke.mock.calls[0]).toEqual(['work_status_agent_sessions', { repositoryPath: '/repo', readSerial: 7, steps: false }]);
    await readAgentSessions('/repo', null, true);
    expect(tauri.invoke.mock.calls.at(-1)?.[1]).toMatchObject({ steps: true });
  });

  it('applies switch commands one after another, in the order the page sent them', async () => {
    tauri.isTauri.mockReturnValue(true);
    const finishes: Array<() => void> = [];
    tauri.invoke.mockImplementation(() => new Promise<void>((resolve) => finishes.push(resolve)));
    const on = setSessionNamesRead(true);
    const off = setSessionNamesRead(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(tauri.invoke).toHaveBeenCalledTimes(1);
    finishes[0]!();
    await on;
    await vi.waitFor(() => expect(tauri.invoke).toHaveBeenCalledTimes(2));
    finishes[1]!();
    await off;
    expect(tauri.invoke.mock.calls.map(([, args]) => args)).toEqual([{ on: true }, { on: false }]);
  });
});
