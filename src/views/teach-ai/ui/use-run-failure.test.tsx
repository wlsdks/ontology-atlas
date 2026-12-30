import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IntlProvider } from 'use-intl';

import messages from '../../../../messages/ko.json';
import { useRunFailure } from './use-run-failure';

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={messages}>{children}</IntlProvider>;
const read = (runtimeId: string, error: string, lines: string[] = []) =>
  renderHook(useRunFailure, { wrapper }).result.current({ refusal: null, noAnswer: { runtimeId, error, lines } }, 'no answer');
const said = messages.agentTalk.trouble;

describe('what a run without an answer says', () => {
  it.each([
    ['claude-acp', 'usage limit reached, resets 3pm', said.limit.title, null],
    ['claude-acp', 'authentication_failed', said.auth.titleClaude, { runtimeId: 'claude-acp' }],
    ['claude-acp', 'something else', 'no answer', null],
  ])('%s: %s', (runtimeId, error, sentence, repair) => {
    expect(read(runtimeId, error, ['a line'])).toEqual({ sentence, repair, raw: `${error}\na line` });
  });

  it('says why Claude Code did not begin in its terminal, and shows no mark of Atlas', () => {
    expect(read('claude-acp', 'talk-open:not-begun-not-heard')).toEqual({ sentence: messages.agentTalk.talk.notBegun['not-heard'].replace('{program}', 'Claude Code'), repair: null, raw: null });
    expect(read('claude-acp', 'talk-open:unknown').sentence).toBe('no answer');
  });

  it('leads to Agents where its account keeps it from starting, and nowhere for another refusal', () => {
    const code = 'talk-open-account-folder-gone';
    expect(read('claude-acp', `talk-open:${code}`)).toEqual({ sentence: messages.failures[code], repair: { runtimeId: 'claude-acp' }, raw: null });
    expect(read('claude-acp', 'talk-open:talk-open-no-room').repair).toBeNull();
  });

  it('tells an answer it could not read from no answer at all', () => {
    expect(read('claude-acp', '', ['Here is a table'])).toEqual({ sentence: messages.teachAi.unreadAnswer.replace('{agent}', 'Claude Code'), repair: null, raw: 'Here is a table' });
    expect(read('claude-acp', '').sentence).toBe('no answer');
  });

  it('has nothing to open when the program said nothing, and hides the mark of a program that ended', () => {
    expect(read('claude-acp', '').raw).toBeNull();
    expect(read('claude-acp', 'agent-exited').raw).toBeNull();
    expect(read('claude-acp', 'agent-exited', ['panic']).raw).toBe('panic');
  });
});
