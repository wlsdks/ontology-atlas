import { describe, expect, it } from 'vitest';

import type { AcpEvent } from '../conversation/acp-events';
import { lastTurnEndedEarly, noteEndedEarly, withEndedEarlyMarks } from './ended-early';

const user = (id: string, text: string): AcpEvent => ({ kind: 'user', id, text });
const agent = (id: string, text: string): AcpEvent => ({ kind: 'agent', id, text });
const shape = (events: readonly AcpEvent[]) => events.map((event) => (event.kind === 'notice' ? event.text : `${event.kind}:${event.kind === 'tool' ? event.title : event.text}`));

describe('an answer that ended early keeps its mark', () => {
  it('stands under its own answer once another request follows, and only once', () => {
    const events = [user('u1', 'Fix it'), agent('a1', 'I will st')];
    noteEndedEarly('after-next', events, 'u1', 'stopped');
    const next = [...withEndedEarlyMarks('after-next', events), user('u2', 'Go on'), agent('a2', 'Done.')];
    expect(shape(next)).toEqual(['user:Fix it', 'agent:I will st', 'turn-stopped', 'user:Go on', 'agent:Done.']);
    expect(withEndedEarlyMarks('after-next', next)).toEqual(next);
  });

  it('finds the same request in a conversation told again under new ids, not its whole twin', () => {
    const events = [user('u1', 'Again'), agent('a1', 'Whole.'), user('u2', 'Again'), agent('a2', 'Ha')];
    noteEndedEarly('told-again', events, 'u2', 'failed');
    const told = [user('r1', 'Again'), agent('r2', 'Whole.'), user('r3', 'Again'), agent('r4', 'Ha')];
    expect(lastTurnEndedEarly('told-again', told)).toBe(true);
    expect(lastTurnEndedEarly('told-again', told.slice(0, 2))).toBe(false);
    expect(lastTurnEndedEarly('another', told)).toBe(false);
    expect(shape(withEndedEarlyMarks('told-again', told))).toEqual(['user:Again', 'agent:Whole.', 'user:Again', 'agent:Ha', 'turn-failed']);
  });

  it('says that nothing was answered when nothing had come back', () => {
    const events = [user('u1', 'Wait')];
    noteEndedEarly('unanswered', events, 'u1', 'stopped');
    expect(shape(withEndedEarlyMarks('unanswered', events))).toEqual(['user:Wait', 'turn-stopped-before-answer']);
  });

  it('does not say that nothing was written once a write was allowed', () => {
    const events: AcpEvent[] = [user('u1', 'Write'), { kind: 'notice', id: 'n1', text: 'applied-without-review' }];
    noteEndedEarly('allowed', events, 'u1', 'stopped');
    expect(shape(withEndedEarlyMarks('allowed', events)).at(-1)).toBe('turn-stopped');
  });

  it('does not say so either where the conversation told again leaves out what was allowed', () => {
    const events: AcpEvent[] = [user('u1', 'Write'), { kind: 'notice', id: 'n1', text: 'applied-without-review' }];
    noteEndedEarly('left-out', events, 'u1', 'stopped');
    expect(shape(withEndedEarlyMarks('left-out', [user('r1', 'Write')]))).toEqual(['user:Write', 'turn-stopped']);
  });

  it('goes by the last end of a request that a conversation told again had lost', () => {
    noteEndedEarly('lost', [user('u1', 'Write'), agent('a1', 'I will')], 'u1', 'stopped');
    const again = [user('u2', 'Write')];
    noteEndedEarly('lost', again, 'u2', 'stopped');
    expect(shape(withEndedEarlyMarks('lost', again))).toEqual(['user:Write', 'turn-stopped-before-answer']);
  });

  it('marks nothing in another conversation', () => {
    const events = [user('u1', 'Fix it'), agent('a1', 'I will st')];
    noteEndedEarly('one', events, 'u1', 'stopped');
    expect(withEndedEarlyMarks('other', events)).toEqual(events);
  });
});
