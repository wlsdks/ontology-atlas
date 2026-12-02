import { describe, expect, it } from 'vitest';

import type { TranscriptItem } from '../../group-events';
import { thoughtHeading, transcriptThoughts } from './transcript-thoughts';

const user = (id: string): TranscriptItem => ({ kind: 'event', event: { kind: 'user', id, text: id } });
const agent = (id: string): TranscriptItem => ({ kind: 'event', event: { kind: 'agent', id, text: id } });
const thoughts = (id: string, ...texts: string[]): TranscriptItem => ({
  kind: 'workGroup',
  id,
  events: texts.map((text, index) => ({ kind: 'thought' as const, id: `${id}-${index}`, text })),
});
const tools = (id: string): TranscriptItem => ({ kind: 'toolRun', id, rows: [], count: 1 });

describe('thoughts in the transcript', () => {
  it('gathers a finished turn behind its last item, and the running turn only once it ends', () => {
    const items = [user('u1'), thoughts('w1', 'a'), tools('t1'), thoughts('w2', 'b'), agent('a1'), user('u2'), thoughts('w3', 'c'), tools('t2')];
    const running = transcriptThoughts(items, true);
    expect([...running.byTurnEnd.keys()]).toEqual([4]);
    expect(running.byTurnEnd.get(4)?.map((thought) => thought.text)).toEqual(['a', 'b']);
    expect(transcriptThoughts(items, false).byTurnEnd.get(7)?.map((thought) => thought.text)).toEqual(['c']);
  });

  it('draws a live line only while the agent is thinking as the last thing it did', () => {
    const thinking = [user('u1'), tools('t1'), thoughts('w1', 'a')];
    expect(transcriptThoughts(thinking, true).liveGroupId).toBe('w1');
    expect(transcriptThoughts([...thinking, tools('t2')], true).liveGroupId).toBeNull();
    expect(transcriptThoughts(thinking, false).liveGroupId).toBeNull();
  });

  it('gives a turn with no thoughts no button', () => {
    expect(transcriptThoughts([user('u1'), agent('a1')], false).byTurnEnd.size).toBe(0);
  });
});

describe('a thought heading', () => {
  it('takes the first line without the bold markers an agent wraps it in', () => {
    expect(thoughtHeading('\n**Checking missing evidence fields**\n\nI need to look at…')).toBe('Checking missing evidence fields');
    expect(thoughtHeading('plain thought')).toBe('plain thought');
  });
});
