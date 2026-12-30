import { describe, expect, it } from 'vitest';

import type { FailedBy, TalkView } from '@/shared/contract/task-asks';

import { lineOf, momentAt, ran, START, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { lapsedSignInOf, seatOf } from './talk-seat';

const LIMIT = 90_000;
const seat = (patch: Parameters<typeof talkOf>[0], atSeconds = 0) => seatOf(talkOf(patch), { nowMs: START + atSeconds * 1000, silentAfterMs: LIMIT });

describe('the foot of a conversation', () => {
  it('names the step that has run longest and counts the others', () => {
    const lines = [lineOf('a', ran('unknown start', 'runs', null)), lineOf('b', ran('later', 'runs', 9)), lineOf('c', ran('first', 'runs', 2)), lineOf('d', ran('over'))];
    expect(seat({ stands: 'works', lines })).toEqual({ is: 'step', about: 'first', startedAtMs: START + 2000, more: 2 });
  });

  it('gives no age to a step nobody heard begin', () => {
    expect(seat({ stands: 'works', lines: [lineOf('a', ran('x', 'runs', null))] })).toMatchObject({ is: 'step', startedAtMs: null });
  });

  it('says since when nothing was heard only after the limit and only with no step running', () => {
    expect(seat({ stands: 'works', lastHeardAt: momentAt(0) }, 89)).toEqual({ is: 'works', silentSince: null });
    expect(seat({ stands: 'works', lastHeardAt: momentAt(0) }, 90)).toEqual({ is: 'works', silentSince: momentAt(0) });
    expect(seat({ stands: 'works', lastHeardAt: null }, 900)).toEqual({ is: 'works', silentSince: null });
  });

  it('gives an answer its time, and its lines only where every change was counted', () => {
    const turn = turnOf('one', { endedAt: momentAt(61), ended: { kind: 'whole' }, files: 2, added: 5, removed: 1 });
    expect(seat({ stands: 'answered', turns: [turn] })).toEqual({ is: 'answered', at: momentAt(61), tookMs: 61_000, files: 2, lines: { added: 5, removed: 1 } });
    expect(seat({ stands: 'answered', turns: [{ ...turn, uncounted: 1 }] })).toMatchObject({ files: 2, lines: null });
  });

  it('says how long the person waited, not how long Atlas heard of it, and nothing where nobody knows', () => {
    const turn = turnOf('one', { startedAt: momentAt(15), endedAt: momentAt(17), ended: { kind: 'whole' } });
    expect(seat({ stands: 'answered', turns: [turn] })).toMatchObject({ tookMs: 17_000 });
    expect(seat({ stands: 'answered', turns: [{ ...turn, askedAt: null }] })).toMatchObject({ at: momentAt(17), tookMs: null });
  });

  it.each<[FailedBy, string | null]>([['rate-limit', 'usageLimit'], ['cloud-sign-in', 'signIn'], ['account-on-hold', 'payment'], ['too-long', 'tooLong'], ['server', null], ['unknown', null]])('says of %s only what a person can act on', (by, help) => {
    expect(seat({ stands: 'failed', turns: [turnOf('one', { endedAt: momentAt(5), ended: { kind: 'failed', by } })] })).toEqual({ is: 'failed', at: momentAt(5), help });
  });

  it('draws nothing where nobody knows', () => {
    for (const stands of ['no-turn', 'unknown', 'ended'] as const) expect(seat({ stands })).toBeNull();
  });
});

it('names the turn that an ended sign-in stopped, and no other failure', () => {
  const failedBy = (by: FailedBy, stands: TalkView['stands'] = 'failed') => lapsedSignInOf({ stands, turns: [turnOf('one'), turnOf('two', { endedAt: momentAt(5), ended: { kind: 'failed', by } })] });
  expect(failedBy('sign-in')).toBe('two');
  // A cloud's own sign-in is not made with a command of Claude Code.
  expect([failedBy('cloud-sign-in'), failedBy('billing'), failedBy('sign-in', 'works'), lapsedSignInOf(null)]).toEqual([null, null, null, null]);
});
