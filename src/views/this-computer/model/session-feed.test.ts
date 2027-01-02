import { describe, expect, it } from 'vitest';

import type { MonitorSession } from '@/widgets/work-monitor';
import { deedsOf, type Deed } from './session-feed';
import type { SessionStep } from './steps';

const did = (seq: number, tool: string, word: string, over: Partial<SessionStep['step']> = {}): SessionStep => ({
  session: {} as MonitorSession, subagent: null, asked: false, going: null, overAtMs: over.endedAtMs === undefined ? seq : over.endedAtMs,
  step: { seq, tool, line: { words: [word], description: null, scriptLines: null, kind: null }, startedAtMs: seq, endedAtMs: seq, failed: false, behind: null, endIsProof: false, ...over },
});

const told = (deed: Deed) => (deed.does === 'commit' ? [deed.does, deed.commit.subject, 0] : [deed.does, deed.newest.step.line.words[0], deed.more]);

describe('what a session did', () => {
  it('reads next to each other are one deed that counts the other files', () => {
    const deeds = deedsOf([did(5, 'Read', 'a'), did(4, 'Read', 'b'), did(3, 'Read', 'a'), did(2, 'Bash', 'ls'), did(1, 'Read', 'c')], 9);
    expect(deeds.map(told)).toEqual([['read', 'a', 1], ['command', 'ls', 0], ['read', 'c', 0]]);
  });

  it('changes join only for one file, and a failure stands alone', () => {
    const deeds = deedsOf([did(5, 'Edit', 'a'), did(4, 'Edit', 'a'), did(3, 'Edit', 'a', { failed: true }), did(2, 'Edit', 'b')], 9);
    expect(deeds.map((deed) => told(deed)[1])).toEqual(['a', 'a', 'b']);
  });

  it('what still runs comes first, then each thing by when it ended, with the commits between', () => {
    const commit = { hash: 'h', subject: 'fix: keep it', atMs: 40, session: null };
    const deeds = deedsOf([did(9, 'Read', 'late', { startedAtMs: 45, endedAtMs: 46 }), did(5, 'Bash', 'long', { startedAtMs: 10, endedAtMs: 50 }), did(3, 'Read', 'early', { startedAtMs: 20, endedAtMs: 21 }), did(1, 'Bash', 'server', { startedAtMs: 1, endedAtMs: null })], 9, [commit]);
    expect(deeds.map((deed) => told(deed)[1])).toEqual(['server', 'long', 'late', 'fix: keep it', 'early']);
  });

  it('the run at the limit still counts its reads', () => {
    const deeds = deedsOf([did(4, 'Bash', 'ls'), did(3, 'Read', 'a'), did(2, 'Read', 'b'), did(1, 'Bash', 'pwd')], 2);
    expect(deeds.map((deed) => told(deed)[2])).toEqual([0, 1]);
  });
});
