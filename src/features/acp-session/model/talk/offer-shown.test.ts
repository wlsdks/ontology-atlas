import { expect, it } from 'vitest';

import type { Offer, OpenAsk, TurnLimit } from '@/shared/contract/task-asks';
import { askOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import { offerShownOf } from './offer-shown';

const WRITE: OpenAsk['what'] = { kind: 'write', file: 'a.md', text: 'one', others: [] };
const COMMAND: OpenAsk['what'] = { kind: 'command', command: 'npm test', description: null, inBackground: false, limitMs: null, others: [] };
const rules = (...names: string[]): Offer => ({ kind: 'rules', rules: names, lasts: 'for-the-person-here' });
const mode = (name: string): Offer => ({ kind: 'mode', mode: name, lasts: 'this-session' });
const shownAt = (what: OpenAsk['what'], offers: Offer[], limit: TurnLimit = 'follows', isAtlas = false) => offerShownOf({ ...askOf('a1', what), offers, isAtlas }, limit)?.at ?? null;

it('shows the first offer that one line can say, by its place among all of them', () => {
  expect(shownAt(COMMAND, [])).toBeNull();
  expect(shownAt(COMMAND, [rules('Bash(npm test *)')])).toBe(0);
  expect(shownAt(COMMAND, [rules(), rules('a', 'b', 'c', 'd'), rules('x'.repeat(200)), rules('Bash(npm\u202Etest)'), rules('Bash(ls)')])).toBe(4);
  expect(shownAt(WRITE, [mode('bypassPermissions'), mode('auto'), mode('acceptEdits')])).toBe(2);
});

it('offers nothing that a limit would ask about again', () => {
  expect(shownAt(WRITE, [mode('acceptEdits')], 'asks-each-write')).toBeNull();
  expect(shownAt(COMMAND, [mode('acceptEdits'), rules('Bash(ls)')], 'asks-each-write')).toBe(1);
  expect(shownAt(COMMAND, [rules('Bash(ls)')], 'reads-only')).toBeNull();
});

it('offers nothing for a tool of Atlas, a plan or a choice', () => {
  expect(shownAt(COMMAND, [rules('mcp__atlas__x')], 'follows', true)).toBeNull();
  expect(shownAt({ kind: 'plan', plan: 'First' }, [mode('acceptEdits')])).toBeNull();
  expect(shownAt({ kind: 'choice', questions: [] }, [rules('x')])).toBeNull();
});

it('offers nothing in a fix, whose run reads no kept settings', () => {
  expect(offerShownOf({ ...askOf('a1', COMMAND), offers: [rules('Bash(ls)')], isAtlas: false }, 'follows', true)).toBeNull();
});
