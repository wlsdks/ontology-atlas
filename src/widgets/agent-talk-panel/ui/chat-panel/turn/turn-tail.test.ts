import { describe, expect, it } from 'vitest';

import { turnTailOf } from './turn-tail';

const working = {
  busy: true, stillWanted: true, awaitingAnswer: false, silent: false, callOpen: false, answering: false,
  last: undefined, stopped: null, isWatched: true, took: null,
} satisfies Parameters<typeof turnTailOf>[0];
const thought = (text: string) => ({ kind: 'thought' as const, id: 'h1', text });

describe('the last line of the conversation', () => {
  it('says the agent works, by its thought when that is the last thing it reported', () => {
    expect(turnTailOf(working)).toEqual({ kind: 'live', heading: null });
    expect(turnTailOf({ ...working, last: thought('**Comparing the domains**\n\nFirst…') })).toEqual({ kind: 'live', heading: 'Comparing the domains' });
    expect(turnTailOf({ ...working, last: thought('  \n') })).toEqual({ kind: 'live', heading: null });
    expect(turnTailOf({ ...working, last: { kind: 'agent', id: 'a1', text: 'Reading first.' } })).toEqual({ kind: 'live', heading: null });
  });

  it('is blank while something else on screen is the live line', () => {
    for (const other of [{ callOpen: true }, { answering: true }, { awaitingAnswer: true }, { silent: true }, { stillWanted: false }]) {
      expect(turnTailOf({ ...working, ...other }), JSON.stringify(other)).toEqual({ kind: 'blank' });
    }
  });

  it('leaves how long a finished turn took, and for a stopped one only that it stopped', () => {
    const over = { ...working, busy: false };
    expect(turnTailOf({ ...over, took: '2m 9s' })).toEqual({ kind: 'took', elapsed: '2m 9s' });
    expect(turnTailOf({ ...over, took: '2m 9s', stopped: 'midway' })).toEqual({ kind: 'stopped', how: 'midway' });
    expect(turnTailOf(over), 'a reopened conversation was not timed here').toEqual({ kind: 'blank' });
  });
});
