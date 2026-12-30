import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { stopServer, type ServerStop } from '@/shared/lib/work-status/tauri-work-status';

import { sessionOf } from '../../model/monitor.fixture';
import type { PortLine } from './port-lines';
import { ANSWER_STANDS_MS, askToStop, confirmStop, forgetPorts, standingOutcome, useStopRun } from './stop-run';

vi.mock('@/shared/lib/work-status/tauri-work-status', () => ({ stopServer: vi.fn() }));

const server = (pid: number) => ({ pid, startSecond: 41, ports: [3000], sessionPid: 7 });
const line = (id: number | null): PortLine => ({ key: '3000:k1', ports: [3000], session: sessionOf(1), holder: 'session', isServer: true, isAirplay: false, tool: 'node', name: null, app: null, script: null, folder: null, worktreeId: null, startedAtMs: null, memoryBytes: null, server: id === null ? null : server(id) });
const answer = (outcome: ServerStop) => ({ question: { line: line(1), server: server(1), sessionNumber: 1, step: null, refused: null }, outcome, atMs: 0 });
const stopped = answer({ kind: 'stopped', memoryBytes: null });

describe('an answer in its row', () => {
  it('stands while the server is gone, and while the last list still holds it', () => {
    expect(standingOutcome(stopped, null, null, 1)).toEqual(stopped.outcome);
    expect(standingOutcome(stopped, line(1), null, 1)).toEqual(stopped.outcome);
  });

  it('takes a process that has its number and another start for another server', () => {
    const reused = { ...line(1), server: { ...server(1), startSecond: 99 } };
    expect(standingOutcome(stopped, reused, null, 1)).toEqual({ kind: 'again', ports: [3000] });
  });

  it('says the session started it again once another server of it listens there', () => {
    expect(standingOutcome(stopped, line(2), null, 1)).toEqual({ kind: 'again', ports: [3000] });
  });

  it('names of the ports it started again only those another server listens on now', () => {
    const vite = answer({ kind: 'stopped', memoryBytes: null });
    vite.question.line = { ...line(1), ports: [3000, 24678] };
    expect(standingOutcome(vite, { ...line(2), ports: [3000, 9229] }, null, 1)).toEqual({ kind: 'again', ports: [3000] });
  });

  it('keeps a server that closed its port and one whose port another holds, once the list has them no more', () => {
    for (const outcome of [{ kind: 'port-closed', memoryBytes: null }, { kind: 'port-held', ports: [3000] }] satisfies ServerStop[]) {
      expect(standingOutcome(answer(outcome), null, 10, 20)).toEqual(outcome);
      expect(standingOutcome(answer(outcome), line(1), null, 1)).toEqual(outcome);
      expect(standingOutcome(answer(outcome), line(2), null, 1)).toBeNull();
    }
    const closed = { ...answer({ kind: 'port-closed', memoryBytes: null }), atMs: 10 };
    expect(standingOutcome(closed, line(1), 10, 20)).toBeNull();
  });

  it('stops saying a server runs once that server is no longer listed', () => {
    const running = answer({ kind: 'still-running', ports: [3000] });
    expect(standingOutcome(running, line(1), null, 1)).toEqual({ kind: 'still-running', ports: [3000] });
    expect(standingOutcome(running, null, null, 1)).toBeNull();
    expect(standingOutcome(running, line(2), null, 1)).toBeNull();
  });

  it('says a server ended whose port could not be checked, until its row reads another one', () => {
    const unchecked = answer({ kind: 'ended-unchecked' });
    expect(standingOutcome(unchecked, null, null, 1)).toEqual({ kind: 'ended-unchecked' });
    expect(standingOutcome(unchecked, line(1), null, 1)).toEqual({ kind: 'ended-unchecked' });
    expect(standingOutcome(unchecked, line(2), null, 1)).toBeNull();
  });

  it('says a stop was asked for and not checked, until its row reads another server', () => {
    const unchecked = answer({ kind: 'unknown' });
    expect(standingOutcome(unchecked, null, null, 1)).toEqual({ kind: 'unknown' });
    expect(standingOutcome(unchecked, line(1), null, 1)).toEqual({ kind: 'unknown' });
    expect(standingOutcome(unchecked, line(2), null, 1)).toBeNull();
  });

  it('stops saying a stop was not checked once a sample that began after the answer lists that server', () => {
    const unchecked = { ...answer({ kind: 'unknown' }), atMs: 10_000 };
    expect(standingOutcome(unchecked, line(1), 9_999, 14_000)).toEqual({ kind: 'unknown' });
    expect(standingOutcome(unchecked, line(1), 10_000, 14_000)).toBeNull();
    expect(standingOutcome(unchecked, null, 10_000, 14_000)).toEqual({ kind: 'unknown' });
  });

  it('leaves its row after a minute', () => {
    expect(standingOutcome(stopped, null, null, ANSWER_STANDS_MS - 1)).not.toBeNull();
    expect(standingOutcome(stopped, null, null, ANSWER_STANDS_MS)).toBeNull();
  });
});

describe('what is kept once a yes is given', () => {
  const session = sessionOf(1, { name: 'NAMED', branch: 'feat/a', recent: [{ tool: 'PLANTED' }] as never }, { name: 'NAMED' });
  const question = () => ({ line: { ...line(1), session, name: 'NAMED', script: 'NAMED.js', folder: 'NAMED/web' }, server: server(1), sessionNumber: 1, step: 'PLANTED', refused: null });
  const held = () => renderHook(() => useStopRun('/repo')).result.current;

  it('is no command and no name of the session, the program, its script or its folder', async () => {
    vi.mocked(stopServer).mockResolvedValueOnce({ kind: 'stopped', memoryBytes: null });
    const asked = question();
    askToStop('/repo', asked);
    await confirmStop(asked);
    expect(held().answers).toMatchObject([{ question: { sessionNumber: 1, line: { ports: [3000], session: { key: 'k1', number: 1 } } } }]);
    expect(JSON.stringify(held())).not.toMatch(/PLANTED|NAMED/);
    forgetPorts();
  });

  it('is neither when the page is left while the server stops, whatever is answered', async () => {
    for (const code of ['cannot-record', 'server-changed']) {
      let settle = (_: ServerStop) => {};
      vi.mocked(stopServer).mockReturnValueOnce(new Promise(resolve => { settle = resolve; }));
      const asked = question();
      askToStop('/repo', asked);
      const stopping = confirmStop(asked);
      forgetPorts();
      expect(JSON.stringify(held())).not.toMatch(/PLANTED|NAMED/);
      settle({ kind: 'not-stopped', code });
      await stopping;
      expect(held().stopping).toBeNull();
      expect(JSON.stringify(held())).not.toMatch(/PLANTED|NAMED/);
      forgetPorts();
    }
  });
});
