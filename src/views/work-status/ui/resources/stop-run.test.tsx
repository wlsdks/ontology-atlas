import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { stopServer, type ServerStop } from '@/shared/lib/work-status/tauri-work-status';

import { sessionOf } from '../../model/monitor.fixture';
import type { PortLine } from './port-lines';
import { ANSWER_STANDS_MS, askToStop, confirmStop, forgetPorts, standingOutcome, useStopRun } from './stop-run';

vi.mock('@/shared/lib/work-status/tauri-work-status', () => ({ stopServer: vi.fn() }));

const line = (id: number | null): PortLine => ({ key: '3000:k1', ports: [3000], session: sessionOf(1), holder: 'session', tool: 'node', name: null, script: null, processes: 1, folder: null, startedAtMs: null, memoryBytes: null, offer: id === null ? null : { id } });
const answer = (outcome: ServerStop) => ({ question: { line: line(1), offer: { id: 1 }, sessionNumber: 1, step: null, notStopped: false }, outcome, atMs: 0 });
const stopped = answer({ status: 'stopped', memoryBytes: null });

describe('an answer in its row', () => {
  it('stands while the server is gone, and while the last list still holds it', () => {
    expect(standingOutcome(stopped, null, null, 1)).toEqual(stopped.outcome);
    expect(standingOutcome(stopped, line(1), null, 1)).toEqual(stopped.outcome);
  });

  it('says the session started it again once another server of it listens there', () => {
    expect(standingOutcome(stopped, line(2), null, 1)).toEqual({ status: 'again' });
  });

  it('stops saying a server runs once that server is no longer listed', () => {
    const running = answer({ status: 'stillRunning' });
    expect(standingOutcome(running, line(1), null, 1)).toEqual({ status: 'stillRunning' });
    expect(standingOutcome(running, null, null, 1)).toBeNull();
    expect(standingOutcome(running, line(2), null, 1)).toBeNull();
  });

  it('says a server ended whose port could not be checked, until its row reads another one', () => {
    const unchecked = answer({ status: 'endedUnchecked' });
    expect(standingOutcome(unchecked, null, null, 1)).toEqual({ status: 'endedUnchecked' });
    expect(standingOutcome(unchecked, line(1), null, 1)).toEqual({ status: 'endedUnchecked' });
    expect(standingOutcome(unchecked, line(2), null, 1)).toBeNull();
  });

  it('says a stop was asked for and not checked, until its row reads another server', () => {
    const unchecked = answer({ status: 'sentUnchecked' });
    expect(standingOutcome(unchecked, null, null, 1)).toEqual({ status: 'sentUnchecked' });
    expect(standingOutcome(unchecked, line(1), null, 1)).toEqual({ status: 'sentUnchecked' });
    expect(standingOutcome(unchecked, line(2), null, 1)).toBeNull();
  });

  it('stops saying a stop was not checked once a sample that began after the answer lists that server', () => {
    const unchecked = { ...answer({ status: 'sentUnchecked' }), atMs: 10_000 };
    expect(standingOutcome(unchecked, line(1), 9_999, 14_000)).toEqual({ status: 'sentUnchecked' });
    expect(standingOutcome(unchecked, line(1), 10_000, 14_000)).toBeNull();
    expect(standingOutcome(unchecked, null, 10_000, 14_000)).toEqual({ status: 'sentUnchecked' });
  });

  it('leaves its row after a minute', () => {
    expect(standingOutcome(stopped, null, null, ANSWER_STANDS_MS - 1)).not.toBeNull();
    expect(standingOutcome(stopped, null, null, ANSWER_STANDS_MS)).toBeNull();
  });
});

describe('what is kept once a yes is given', () => {
  const session = sessionOf(1, { name: 'NAMED', branch: 'feat/a', recent: [{ tool: 'PLANTED' }] as never }, { name: 'NAMED' });
  const question = () => ({ line: { ...line(1), session, name: 'NAMED', script: 'NAMED.js', folder: 'NAMED/web' }, offer: { id: 1 }, sessionNumber: 1, step: 'PLANTED', notStopped: false });
  const held = () => renderHook(() => useStopRun('/repo')).result.current;

  it('is no command and no name of the session, the program, its script or its folder', async () => {
    vi.mocked(stopServer).mockResolvedValueOnce({ status: 'stopped', memoryBytes: null });
    const asked = question();
    askToStop('/repo', asked);
    await confirmStop(asked);
    expect(held().answers).toMatchObject([{ question: { sessionNumber: 1, line: { ports: [3000], session: { key: 'k1', number: 1 } } } }]);
    expect(JSON.stringify(held())).not.toMatch(/PLANTED|NAMED/);
    forgetPorts();
  });

  it('is neither when the page is left while the server stops, whatever is answered', async () => {
    for (const outcome of [null, { status: 'changed' }] as const) {
      let settle = (_: ServerStop | null) => {};
      vi.mocked(stopServer).mockReturnValueOnce(new Promise(resolve => { settle = resolve; }));
      const asked = question();
      askToStop('/repo', asked);
      const stopping = confirmStop(asked);
      forgetPorts();
      expect(JSON.stringify(held())).not.toMatch(/PLANTED|NAMED/);
      settle(outcome);
      await stopping;
      expect(held().stopping).toBeNull();
      expect(JSON.stringify(held())).not.toMatch(/PLANTED|NAMED/);
      forgetPorts();
    }
  });
});
