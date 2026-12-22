import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';

import { holdsKeptWords } from '@/shared/lib/navigation/kept-words';

import { answerDraftKey, useAnswerDrafts } from './answer-drafts';

const row = (statement: string, line: number) => ({ slug: 'capabilities/invoice', line, statement, state: 'question' as const, paths: [] });

it('a half-written answer stays with its question when its line moves, and in its own folder', () => {
  const key = answerDraftKey('/one', row('Who signs?', 4));
  expect(answerDraftKey('/one', row('Who signs?', 9))).toBe(key);
  expect(answerDraftKey('/two', row('Who signs?', 4))).not.toBe(key);
});

it('a half-written answer is there on the other screen, and in one already open', () => {
  const needsYou = renderHook(useAnswerDrafts);
  act(() => needsYou.result.current[1]((drafts) => ({ ...drafts, a: 'Half an ans' })));
  const review = renderHook(useAnswerDrafts);
  expect(review.result.current[0]).toEqual({ a: 'Half an ans' });

  act(() => review.result.current[1]((drafts) => ({ ...drafts, b: 'Another' })));
  expect(needsYou.result.current[0]).toEqual({ a: 'Half an ans', b: 'Another' });
});

it('a turn that ends after its screen is gone clears only its own answer', () => {
  const left = renderHook(useAnswerDrafts);
  act(() => left.result.current[1](() => ({ sent: 'Yes.' })));
  const [, update] = left.result.current;
  left.unmount();

  const next = renderHook(useAnswerDrafts);
  act(() => next.result.current[1]((drafts) => ({ ...drafts, typed: 'Since' })));
  act(() => update(({ sent: _sent, ...others }) => others));
  expect(next.result.current[0]).toEqual({ typed: 'Since' });
});

it('quitting asks while a half-written answer is kept, and not once it is empty', () => {
  const { result } = renderHook(useAnswerDrafts);
  act(() => result.current[1](() => ({ a: 'Half an ans' })));
  expect(holdsKeptWords()).toBe(true);
  act(() => result.current[1](() => ({ a: ' ' })));
  expect(holdsKeptWords()).toBe(false);
});
