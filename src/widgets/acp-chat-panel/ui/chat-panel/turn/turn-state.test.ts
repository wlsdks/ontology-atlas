import { describe, expect, it } from 'vitest';

import { TEXT_ARRIVING_MS } from '../../turn-activity';
import {
  displayStatusOf,
  isAwaitingAnswer,
  isTextArriving,
  isTurnStillWanted,
  lastUserEventIndexOf,
  stoppedTurnOf,
  turnClockPhaseOf,
  turnWorkPhaseOf,
} from './turn-state';

const row = (id: string, kind: string) => ({ id, kind }) as never;

describe('lastUserEventIndexOf', () => {
  it('finds the last message of the person, or -1', () => {
    expect(lastUserEventIndexOf([row('a', 'user'), row('b', 'agent'), row('c', 'user'), row('d', 'tool')])).toBe(2);
    expect(lastUserEventIndexOf([row('b', 'agent')])).toBe(-1);
    expect(lastUserEventIndexOf([])).toBe(-1);
  });
});

describe('displayStatusOf', () => {
  it('lets a stopped connection override, and reads idle as starting', () => {
    expect(displayStatusOf(true, 'ready')).toBe('stopped');
    expect(displayStatusOf(false, 'idle')).toBe('starting');
    expect(displayStatusOf(false, 'thinking')).toBe('thinking');
  });
});

describe('turn clock', () => {
  it('runs only while busy and says whether a card is being waited on', () => {
    expect(isAwaitingAnswer(true, true)).toBe(true);
    expect(isAwaitingAnswer(false, true)).toBe(false);
    expect(turnClockPhaseOf(false, true)).toBeNull();
    expect(turnClockPhaseOf(true, true)).toBe('awaiting');
    expect(turnClockPhaseOf(true, false)).toBe('thinking');
  });
});

describe('stoppedTurnOf', () => {
  const stopped = { busy: false, events: [row('u1', 'user')], lastUserEventIndex: 0, cancelledWaitTurnId: 'u1' };

  it('says the turn stopped before the answer while nothing had come back', () => {
    expect(stoppedTurnOf(stopped)).toBe('beforeAnswer');
    expect(stoppedTurnOf({ ...stopped, events: [row('u1', 'user'), row('h1', 'thought')] })).toBe('beforeAnswer');
  });

  it('says it stopped midway after a tool ran or text arrived', () => {
    expect(stoppedTurnOf({ ...stopped, events: [row('u1', 'user'), row('t1', 'tool')] })).toBe('midway');
    expect(stoppedTurnOf({ ...stopped, events: [row('u1', 'user'), row('a1', 'agent')] })).toBe('midway');
  });

  it('says nothing while busy, for another turn, or without a stop', () => {
    expect(stoppedTurnOf({ ...stopped, busy: true })).toBeNull();
    expect(stoppedTurnOf({ ...stopped, cancelledWaitTurnId: 'u0' })).toBeNull();
    expect(stoppedTurnOf({ ...stopped, cancelledWaitTurnId: null })).toBeNull();
    expect(stoppedTurnOf({ ...stopped, lastUserEventIndex: -1 })).toBeNull();
  });
});

describe('isTurnStillWanted', () => {
  it('ends when the person stopped the turn or an error came', () => {
    expect(isTurnStillWanted('u1', null, null)).toBe(true);
    expect(isTurnStillWanted('u1', 'u1', null)).toBe(false);
    expect(isTurnStillWanted('u1', null, 'boom')).toBe(false);
    expect(isTurnStillWanted(null, null, null)).toBe(false);
  });
});

describe('turnWorkPhaseOf', () => {
  const base = {
    turnStillWanted: true,
    busy: true,
    hasPendingPermission: false,
    turnSilent: false,
    status: 'thinking' as const,
    watchedTurnId: 'u1',
    lastUserEventId: 'u1',
    hasCompletedAgentAnswer: false,
  };

  it('works while the agent runs, but not behind a waiting card or a silence notice', () => {
    expect(turnWorkPhaseOf(base)).toBe('working');
    expect(turnWorkPhaseOf({ ...base, hasPendingPermission: true })).toBeNull();
    expect(turnWorkPhaseOf({ ...base, turnSilent: true })).toBeNull();
    expect(turnWorkPhaseOf({ ...base, turnStillWanted: false })).toBeNull();
  });

  it('is done only for a turn this panel watched, once its answer is in', () => {
    const finished = { ...base, busy: false, status: 'ready' as const, hasCompletedAgentAnswer: true };
    expect(turnWorkPhaseOf(finished)).toBe('done');
    expect(turnWorkPhaseOf({ ...finished, watchedTurnId: 'u0' })).toBeNull();
    expect(turnWorkPhaseOf({ ...finished, hasCompletedAgentAnswer: false })).toBeNull();
    expect(turnWorkPhaseOf({ ...finished, status: 'starting' })).toBeNull();
  });
});

describe('isTextArriving', () => {
  it('holds for a short window after the last update', () => {
    expect(isTextArriving(null, 5_000)).toBe(false);
    expect(isTextArriving(1_000, null)).toBe(true);
    expect(isTextArriving(1_000, 1_000 + TEXT_ARRIVING_MS - 1)).toBe(true);
    expect(isTextArriving(1_000, 1_000 + TEXT_ARRIVING_MS)).toBe(false);
  });
});
