import { describe, expect, it } from 'vitest';

import type { ServerStop } from '@/shared/lib/work-status/tauri-work-status';

import { sessionOf } from '../../model/monitor.fixture';
import type { PortLine } from './port-lines';
import { ANSWER_STANDS_MS, standingOutcome } from './stop-run';

const line = (id: number | null): PortLine => ({ key: '3000:k1', ports: [3000], session: sessionOf(1), holder: 'session', tool: 'node', name: null, folder: null, startedAtMs: null, memoryBytes: null, offer: id === null ? null : { id } });
const answer = (outcome: ServerStop) => ({ question: { line: line(1), offer: { id: 1 }, sessionNumber: 1, step: null, notStopped: false }, outcome, atMs: 0 });
const stopped = answer({ status: 'stopped', memoryBytes: null });

describe('an answer in its row', () => {
  it('stands while the server is gone, and while the last list still holds it', () => {
    expect(standingOutcome(stopped, null, 1)).toEqual(stopped.outcome);
    expect(standingOutcome(stopped, line(1), 1)).toEqual(stopped.outcome);
  });

  it('says the session started it again once another server of it listens there', () => {
    expect(standingOutcome(stopped, line(2), 1)).toEqual({ status: 'again' });
  });

  it('stops saying a server runs once that server is no longer listed', () => {
    const running = answer({ status: 'stillRunning' });
    expect(standingOutcome(running, line(1), 1)).toEqual({ status: 'stillRunning' });
    expect(standingOutcome(running, null, 1)).toBeNull();
    expect(standingOutcome(running, line(2), 1)).toBeNull();
  });

  it('leaves its row after a minute', () => {
    expect(standingOutcome(stopped, null, ANSWER_STANDS_MS - 1)).not.toBeNull();
    expect(standingOutcome(stopped, null, ANSWER_STANDS_MS)).toBeNull();
  });
});
