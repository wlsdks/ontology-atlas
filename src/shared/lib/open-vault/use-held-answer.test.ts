import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import { NO_ANSWER_CODE, SEARCH_GIVE_UP_MS, useHeldAnswer, type HeldAnswerInput } from './use-held-answer';

interface Asked {
  input: string;
  answer: (value: string[]) => void;
  refuse: (error: unknown) => void;
}

let asked: Asked[] = [];
const askCache = new Map<string, () => Promise<string[]>>();

/** One stable ask per input and revision, as a surface memoises it. */
function askFor(input: string, revision = 1): () => Promise<string[]> {
  const key = `${revision}:${input}`;
  let ask = askCache.get(key);
  if (!ask) {
    ask = () =>
      new Promise<string[]>((answer, refuse) => {
        asked.push({ input, answer, refuse });
      });
    askCache.set(key, ask);
  }
  return ask;
}

type Props = Partial<HeldAnswerInput<string[]>> & { input: string | null };

function render(initial: Props) {
  return renderHook((props: Props) => useHeldAnswer<string[]>({ scope: 'folder-a', ask: props.input === null ? null : askFor(props.input), ...props }), {
    initialProps: initial,
  });
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('useHeldAnswer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    asked = [];
    askCache.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds the last answer while the next input is asked, and drops a reply to an older input', async () => {
    const { result, rerender } = render({ input: 'aut' });
    await act(async () => asked[0]?.answer(['authentication']));
    expect(result.current.held).toMatchObject({ status: 'answered', input: 'aut', value: ['authentication'] });
    expect(result.current.behind).toBe(false);

    rerender({ input: 'auth' });
    expect(asked).toHaveLength(2);
    expect(result.current.held).toMatchObject({ input: 'aut' });
    expect(result.current.behind).toBe(true);

    rerender({ input: 'authe' });
    await act(async () => asked[1]?.answer(['author profile']));
    expect(result.current.held).toMatchObject({ input: 'aut', value: ['authentication'] });

    await act(async () => asked[2]?.answer(['authentication']));
    expect(result.current.held).toMatchObject({ input: 'authe' });
    expect(result.current.behind).toBe(false);
  });

  it('names the wait only after 400 ms behind, and a later key does not restart that clock', async () => {
    const { result, rerender } = render({ input: 'a' });
    await act(async () => vi.advanceTimersByTimeAsync(300));
    rerender({ input: 'au' });
    await act(async () => vi.advanceTimersByTimeAsync(99));
    expect(result.current.waitNamed).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(result.current.waitNamed).toBe(true);
    await act(async () => asked[1]?.answer(['author']));
    expect(result.current.waitNamed).toBe(false);
    expect(result.current.behind).toBe(false);
  });

  it('holds a failure until the next answer, and the next key asks exactly once more', async () => {
    const { result, rerender } = render({ input: 'auth' });
    await act(async () => asked[0]?.refuse('search-failed'));
    expect(result.current.held).toEqual(expect.objectContaining({ status: 'failed', code: 'search-failed', input: 'auth' }));
    expect(asked).toHaveLength(1);

    rerender({ input: 'authe' });
    expect(asked).toHaveLength(2);
    expect(result.current.held).toMatchObject({ status: 'failed', input: 'auth' });
    await act(async () => asked[1]?.answer(['authentication']));
    expect(result.current.held).toMatchObject({ status: 'answered', input: 'authe' });
  });

  it.each(['cancelled', 'stale-revision', 'stale-open'])('never treats a search that ended as %s as a failure', async (code) => {
    const { result } = render({ input: 'auth' });
    await act(async () => asked[0]?.refuse(code));
    expect(result.current.held).toBeNull();
    expect(result.current.behind).toBe(true);
  });

  it('asks again once per press, after the snapshot is sent again', async () => {
    const resend = vi.fn();
    const { result } = render({ input: 'auth', beforeAskAgain: resend });
    await act(async () => asked[0]?.refuse(codedFailure('search-failed')));
    act(() => result.current.askAgain());
    expect(resend).toHaveBeenCalledTimes(1);
    expect(asked).toHaveLength(2);
    expect(result.current.held).toMatchObject({ status: 'failed' });
    expect(result.current.behind).toBe(true);
  });

  it('draws a refused snapshot as a failure without asking', () => {
    const { result } = render({ input: 'auth', ask: null, refusal: 'snapshot-malformed' });
    expect(asked).toHaveLength(0);
    expect(result.current.held).toMatchObject({ status: 'failed', code: 'snapshot-malformed' });
    expect(result.current.behind).toBe(false);
  });

  it('fails with no-answer ten seconds after the newest request, and a newer request moves that', async () => {
    const { result, rerender } = render({ input: 'a' });
    await act(async () => vi.advanceTimersByTimeAsync(9_000));
    rerender({ input: 'au' });
    await act(async () => vi.advanceTimersByTimeAsync(SEARCH_GIVE_UP_MS - 1));
    expect(result.current.held).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(result.current.held).toMatchObject({ status: 'failed', input: 'au', code: NO_ANSWER_CODE });
  });

  it('drops what it holds in the render that clears the field or changes the folder', async () => {
    const { result, rerender } = render({ input: 'aut' });
    await act(async () => asked[0]?.answer(['authentication']));
    rerender({ input: null });
    expect(result.current.held).toBeNull();
    expect(result.current.behind).toBe(false);
    rerender({ input: 'aut', ask: askFor('aut', 2) });
    expect(result.current.held).toBeNull();

    await act(async () => asked[1]?.answer(['authentication']));
    rerender({ input: 'aut', scope: 'folder-b', ask: askFor('aut', 3) });
    expect(result.current.held).toBeNull();
    await flush();
  });
});
