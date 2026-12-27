import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ChatSuggestion } from '@/features/acp-session';

import { useTranscriptSignals } from './use-transcript-signals';

type Options = Parameters<typeof useTranscriptSignals>[0];

const row = (id: string, kind: 'user' | 'agent', text = 'words') => ({ id, kind, text }) as never;
const answered = [row('u1', 'user', 'Build the first ontology.'), row('a1', 'agent', 'It is ready.')];
const suggestions: readonly ChatSuggestion[] = [{ kind: 'check', params: { count: 12 } }] as never;

/** A finished turn with one answer: the state in which the next steps are offered. */
const finished: Options = {
  events: answered,
  status: 'ready',
  pending: null,
  error: null,
  draft: '',
  suggestions,
  followTranscript: () => {},
  restoreTranscript: () => {},
};

const offered = (options: Partial<Options>) =>
  renderHook(() => useTranscriptSignals({ ...finished, ...options })).result.current.showPostTurnSuggestions;

describe('suggestions for a finished conversation: connect the answer to the next action', () => {
  it('suggestions step back while the user writes or reviews a permission', () => {
    expect(offered({}), 'a finished turn offers its next steps').toBe(true);
    expect(offered({ draft: 'Words of my own' })).toBe(false);
    expect(offered({ pending: { requestId: 91 } as never })).toBe(false);
  });

  it('does not attach a previous answer as the next action of a new unanswered turn', () => {
    expect(offered({ events: [...answered, row('u2', 'user', 'A second question')] })).toBe(false);
  });
});
