import { describe, expect, it } from 'vitest';

import {
  EMPTY_ATTENTION_LEDGER,
  nextAttention,
  type AgentTaskObservation,
  type AttentionLedger,
  type AttentionMoment,
} from './attention-moments';

const ALL: ReadonlySet<AttentionMoment> = new Set(['waiting', 'finished', 'failed']);
const AWAY = { focused: false, moments: ALL };
const HERE = { focused: true, moments: ALL };

function task(patch: Partial<AgentTaskObservation> = {}): AgentTaskObservation {
  return {
    key: 'run:turn:1:1',
    turn: '0',
    state: 'running',
    agent: 'Claude Code',
    folderName: 'storefront',
    source: 'hosted',
    startedAt: 1_000,
    endedAt: null,
    ...patch,
  };
}

/** Feeds the readings in order and collects every alert raised. */
function play(readings: AgentTaskObservation[][], context = AWAY, from: AttentionLedger = EMPTY_ATTENTION_LEDGER) {
  let ledger = from;
  const raised: string[] = [];
  for (const reading of readings) {
    const next = nextAttention(ledger, reading, context);
    ledger = next.ledger;
    raised.push(...next.alerts.map((alert) => `${alert.moment}:${alert.agent}:${alert.folderName}`));
  }
  return { ledger, raised };
}

describe('nextAttention', () => {
  it('raises each moment once while the window is in the background', () => {
    const { raised } = play([
      [task()],
      [task({ state: 'waiting' })],
      [task({ state: 'waiting' })],
      [task({ state: 'running' })],
      [task({ state: 'finished', endedAt: 9_000 })],
      [task({ state: 'finished', endedAt: 9_000 })],
    ]);
    expect(raised).toEqual(['waiting:Claude Code:storefront', 'finished:Claude Code:storefront']);
  });

  it('raises nothing while the window has focus, and does not raise it later either', () => {
    const here = play([[task()], [task({ state: 'waiting' })], [task({ state: 'failed', endedAt: 2_000 })]], HERE);
    expect(here.raised).toEqual([]);
    const later = play([[task({ state: 'failed', endedAt: 2_000 })]], AWAY, here.ledger);
    expect(later.raised).toEqual([]);
  });

  it('asks again for a wait in a new request of the same task, never twice for one', () => {
    const { raised } = play([
      [task({ key: 'run:mapping:1', turn: '1' })],
      [task({ key: 'run:mapping:1', turn: '1', state: 'waiting' })],
      [task({ key: 'run:mapping:1', turn: '1', state: 'running' })],
      [task({ key: 'run:mapping:1', turn: '1', state: 'waiting' })],
      [task({ key: 'run:mapping:1', turn: '2', state: 'waiting' })],
    ]);
    expect(raised).toEqual(['waiting:Claude Code:storefront', 'waiting:Claude Code:storefront']);
  });

  it('says nothing of a task that was already over when it was first read', () => {
    expect(play([[task({ state: 'finished', endedAt: 2_000 })]]).raised).toEqual([]);
    expect(play([[task({ state: 'failed', endedAt: 2_000 })]]).raised).toEqual([]);
  });

  it('keeps quiet ends quiet: a Stop the person pressed is theirs to know', () => {
    expect(play([[task()], [task({ state: 'quiet', endedAt: 2_000 })]]).raised).toEqual([]);
  });

  it('consumes a moment the person turned off, so turning it on later does not replay it', () => {
    const off = play([[task()], [task({ state: 'failed', endedAt: 2_000 })]], { focused: false, moments: new Set(['waiting']) });
    expect(off.raised).toEqual([]);
    expect(play([[task({ state: 'failed', endedAt: 2_000 })]], AWAY, off.ledger).raised).toEqual([]);
  });

  it('does not announce a log session twice when an Atlas run already reported the same work', () => {
    const hosted = task({ startedAt: 10_000, endedAt: 50_000, state: 'finished' });
    const logged = task({ key: 'log:10500', turn: '10500', source: 'log', startedAt: 10_500 });
    const outside = task({ key: 'log:900000', turn: '900000', source: 'log', agent: 'Codex', startedAt: 900_000 });
    const { raised } = play([
      [hosted, logged, outside],
      [hosted, { ...logged, state: 'finished', endedAt: 60_000 }, { ...outside, state: 'finished', endedAt: 950_000 }],
    ]);
    expect(raised).toEqual(['finished:Codex:storefront']);
  });

  it('forgets a task once it is no longer read', () => {
    const { ledger } = play([[task()], []]);
    expect(ledger.tasks.size).toBe(0);
    expect(ledger.fired.size).toBe(0);
  });
});
