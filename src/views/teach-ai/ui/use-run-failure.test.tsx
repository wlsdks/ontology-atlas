import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IntlProvider } from 'use-intl';

import messages from '../../../../messages/ko.json';
import { useRunFailure } from './use-run-failure';

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={messages}>{children}</IntlProvider>;
const read = (runtimeId: string, error: string, lines: string[] = []) =>
  renderHook(useRunFailure, { wrapper }).result.current({ refusal: null, noAnswer: { runtimeId, error, lines } }, 'no answer');
const said = messages.acpChat.trouble;

describe('what a run without an answer says', () => {
  it.each([
    ['claude-acp', 'usage limit reached, resets 3pm', said.limit.title, null],
    ['claude-acp', 'authentication_failed', said.auth.titleClaude, { kind: 'signIn', runtimeId: 'claude-acp' }],
    ['claude-acp', 'fetch failed: ENOTFOUND', said.network.title, null],
    ['claude-acp', 'spawn npx ENOENT', said.launch.title, { kind: 'setUp', runtimeId: 'claude-acp' }],
    ['claude-acp', 'something else', 'no answer', null],
  ])('%s: %s', (runtimeId, error, sentence, repair) => {
    expect(read(runtimeId, error, ['a line'])).toEqual({ sentence, repair, raw: `${error}\na line` });
  });

  it('says why Claude Code did not begin in its terminal, and shows no mark of Atlas', () => {
    expect(read('claude-acp', 'talk-open:not-begun-not-heard')).toEqual({ sentence: messages.acpChat.talk.notBegun['not-heard'].replace('{program}', 'Claude Code'), repair: null, raw: null });
    expect(read('claude-acp', 'talk-open:unknown').sentence).toBe('no answer');
  });

  it('asks for the first sign-in where Atlas started nothing without one', () => {
    expect(read('claude-acp', 'sign-in-needed')).toEqual({
      sentence: messages.agentSetup.inAgents.why, repair: { kind: 'signIn', runtimeId: 'claude-acp' }, raw: null,
    });
  });

  it('has nothing to open when the program said nothing, and hides the mark of a program that ended', () => {
    expect(read('claude-acp', '').raw).toBeNull();
    expect(read('claude-acp', 'agent-exited').raw).toBeNull();
    expect(read('claude-acp', 'agent-exited', ['panic']).raw).toBe('panic');
  });
});
