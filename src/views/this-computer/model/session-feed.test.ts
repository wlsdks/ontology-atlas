import { describe, expect, it } from 'vitest';

import type { MonitorSession } from '@/widgets/work-monitor';
import { deedsOf } from './session-feed';
import type { SessionStep } from './steps';

const did = (seq: number, tool: string, word: string, over: Partial<SessionStep['step']> = {}): SessionStep => ({
  session: {} as MonitorSession, subagent: null, asked: false,
  step: { seq, tool, line: { words: [word], description: null, scriptLines: null, kind: null }, startedAtMs: seq, endedAtMs: seq, failed: false, ...over },
});

describe('what a session did', () => {
  it('reads next to each other are one deed that counts the other files', () => {
    const deeds = deedsOf([did(5, 'Read', 'a'), did(4, 'Read', 'b'), did(3, 'Read', 'a'), did(2, 'Bash', 'ls'), did(1, 'Read', 'c')], 9);
    expect(deeds.map(({ does, more, newest }) => [does, newest.step.line.words[0], more])).toEqual([['read', 'a', 1], ['command', 'ls', 0], ['read', 'c', 0]]);
  });

  it('changes join only for one file, and a failure stands alone', () => {
    const deeds = deedsOf([did(5, 'Edit', 'a'), did(4, 'Edit', 'a'), did(3, 'Edit', 'a', { failed: true }), did(2, 'Edit', 'b')], 9);
    expect(deeds.map(({ newest }) => newest.step.seq)).toEqual([5, 3, 2]);
  });

  it('the run at the limit still counts its reads', () => {
    const deeds = deedsOf([did(4, 'Bash', 'ls'), did(3, 'Read', 'a'), did(2, 'Read', 'b'), did(1, 'Bash', 'pwd')], 2);
    expect(deeds.map(({ more }) => more)).toEqual([0, 1]);
  });
});
