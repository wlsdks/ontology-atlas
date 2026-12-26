import { describe, expect, it, vi } from 'vitest';

import type { EarlierLines, TalkChange, TalkView } from '@/shared/contract/task-asks';

import { lineOf, saidOf, talkOf } from './talk.fixture';
import { hearingOf, talkOffer } from './talk-place';
import { createTaskTalk } from './task-talk';

function opened(first: TalkView, answers: (EarlierLines | 'lost')[] = []) {
  let tell!: { onSnapshot: (talk: TalkView) => void; onChange: (change: TalkChange) => void; onFailed: () => void };
  const close = vi.fn();
  const asked: { line: string; answer: () => void }[] = [];
  const talk = createTaskTalk({
    read: (reader) => {
      tell = reader;
      return close;
    },
    before: (line) => new Promise((resolve) => asked.push({ line, answer: () => resolve(answers.shift() ?? 'lost') })),
  });
  const leave = talk.subscribe(() => {});
  tell.onSnapshot(first);
  return { talk, leave, close, asked, change: (change: TalkChange) => tell.onChange(change), fail: () => tell.onFailed() };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));
const view = talkOf({ earlier: 2, lines: [lineOf('c', saidOf('C'))] });
const before = (id: string, earlier: number): EarlierLines => ({ lines: [lineOf(id, saidOf(id))], turns: [], earlier });

describe('one conversation on the page', () => {
  it('is read once for all who look and closed with the last', () => {
    const { talk, leave, close } = opened(view);
    const second = talk.subscribe(() => {});
    leave();
    expect(close).not.toHaveBeenCalled();
    second();
    expect(close).toHaveBeenCalledOnce();
  });

  it('asks for earlier lines one part at a time', async () => {
    const { talk, asked } = opened(view, [before('b', 1)]);
    void talk.loadEarlier();
    void talk.loadEarlier();
    expect(asked.map(({ line }) => line)).toEqual(['c']);
    asked[0]!.answer();
    await settle();
    expect(talk.read().talk).toMatchObject({ earlier: 1, lines: [{ id: 'b' }, { id: 'c' }] });
  });

  it('asks again where an earlier line changed while the answer was under way', async () => {
    const { talk, asked, change } = opened(view, [before('old', 1), before('b', 1)]);
    void talk.loadEarlier();
    change({ kind: 'grew', id: 'b', text: '!' });
    asked[0]!.answer();
    await settle();
    asked[1]!.answer();
    await settle();
    expect(talk.read().talk!.lines.map(({ id }) => id)).toEqual(['b', 'c']);
  });

  it('says that earlier lines are lost and does not ask for them again', async () => {
    const { talk, asked } = opened(view, ['lost']);
    void talk.loadEarlier();
    asked[0]!.answer();
    await settle();
    await talk.loadEarlier();
    expect([talk.read().isEarlierLost, asked.length]).toEqual([true, 1]);
  });

  it('holds nothing of a conversation that cannot be read', () => {
    const { talk, fail } = opened(view);
    fail();
    expect(talk.read()).toMatchObject({ talk: null, isUnread: true });
  });
});

describe('what the middle can show', () => {
  it.each([
    [null, true, false, 'none'], [null, true, true, 'waits'], ['yes', false, false, 'both'], ['unread', true, true, 'none'],
    ['not-yet', true, false, 'first'], ['not-yet', true, true, 'off'], ['not-yet', false, true, 'none'], ['unreadable', true, true, 'off'],
  ] as const)('hears %s, running %s, listed %s: %s', (hears, isRunning, isListed, offer) => {
    expect(talkOffer(hears, { isRunning, isListed })).toBe(offer);
  });
});

describe('a program that is over', () => {
  const over = talkOf({ hears: 'yes', stands: 'ended' });

  it('leaves its terminal in front where it said nothing, for its end alone counts as heard', () => {
    expect(hearingOf({ talk: over, isUnread: false })).toBe('wordless');
    expect(talkOffer('wordless', { isRunning: false, isListed: false })).toBe('none');
  });

  it('keeps its conversation where there is a word of it, or it still runs', () => {
    expect(hearingOf({ talk: { ...over, lines: [lineOf('a', saidOf('Hi'))] }, isUnread: false })).toBe('yes');
    expect(hearingOf({ talk: { ...over, earlier: 3 }, isUnread: false })).toBe('yes');
    expect(hearingOf({ talk: { ...over, stands: 'works' }, isUnread: false })).toBe('yes');
  });
});
