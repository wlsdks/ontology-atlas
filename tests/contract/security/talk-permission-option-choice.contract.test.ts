import { describe, expect, it } from 'vitest';

import { ALLOW_ONCE, REFUSE, requestOf } from '@/features/acp-session/model/talk/ask-of-talk';
import { runningOptionOf } from '@/features/acp-session/model/permissions/running-answer';
import type { OpenAsk, Wanted } from '@/shared/contract/task-asks';

/**
 * A press in Atlas answers one question. What an agent may do from then on is a rule of the program's own, which
 * the person makes in the program or presses as an offer the program itself wrote.
 */
const PLACE = { folder: '/vault', sessionId: 's-1' };
const asked = (what: Wanted): OpenAsk => ({ id: 'ask-1', step: 'call-1', tool: 'Bash', isAtlas: false, elsewhere: null, what }) as OpenAsk;

const QUESTIONS: readonly [string, Wanted][] = [
  ['a command', { kind: 'command', command: 'git commit', description: null, inBackground: false, limitMs: null, others: [] } as unknown as Wanted],
  ['a write', { kind: 'write', file: 'a.md', text: 'a', others: [] } as unknown as Wanted],
  ['an edit', { kind: 'edit', file: 'a.md', before: 'a', after: 'b', everywhere: false, others: [] } as unknown as Wanted],
  ['another tool', { kind: 'tool', name: 'mcp__mail__send', fields: [] } as unknown as Wanted],
  ['a plan, whose own "yes" of the program can raise the mode', { kind: 'plan', plan: '1. a' } as unknown as Wanted],
];

describe('an answer in Atlas ends with the call it answers', () => {
  it.each(QUESTIONS)('offers %s one yes for this call and one no', (_, what) => {
    const { options } = requestOf(asked(what), PLACE);
    expect(options.map(({ kind, optionId }) => [kind, optionId])).toEqual([['allow_once', ALLOW_ONCE], ['reject_once', REFUSE]]);
  });

  it('gives a question with choices no bare yes', () => {
    const { options } = requestOf(asked({ kind: 'choice', questions: [] } as unknown as Wanted), PLACE);
    expect(options.map(({ kind }) => kind)).toEqual(['reject_once']);
  });

  it('finds the answer by what it does, wherever it stands among the options', () => {
    const request = requestOf(asked(QUESTIONS[0]![1]), PLACE);
    const lasting = { optionId: 'always', kind: 'allow_always', name: 'Always' };
    const options = [lasting, ...request.options].reverse() as typeof request.options;
    expect(runningOptionOf({ ...request, options }, 'allow_once')).toBe(ALLOW_ONCE);
    expect(runningOptionOf({ ...request, options }, 'reject_once')).toBe(REFUSE);
  });
});
