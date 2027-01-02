import { act, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { forClosedWindow, STAYS_IN } from '../../../shared/lib/desktop-shell/closed-window';
import { attention, finishedAfter } from '../model/attention-switches';
import { AgentAttentionWatcher } from './AgentAttentionWatcher';

vi.mock('../model/use-agent-attention', () => ({ useAgentAttentionWatch: () => undefined }));
vi.mock('../model/use-disk-news', () => ({ useDiskNews: () => undefined }));

afterEach(() => window.localStorage.clear());

it('tells Rust of the length chosen for finished work, and of none while a notice is not wanted', () => {
  const over = () => forClosedWindow().tellsOfWorkOverMinutes;
  render(<AgentAttentionWatcher runs={{} as never} />);
  expect(over()).toBeNull();
  act(() => finishedAfter.write(15));
  expect(over()).toBe(15);
  for (const wanted of [attention.finished, attention.systemNotification]) {
    act(() => wanted.write(false));
    expect(over()).toBeNull();
    act(() => wanted.write(true));
    expect(over()).toBe(15);
  }
});

it('tells Rust to say when a task ends at any length, and whether that sounds', () => {
  const told = () => [forClosedWindow().tellsOfTaskEnds, forClosedWindow().noticesSound];
  const { unmount } = render(<AgentAttentionWatcher runs={{} as never} />);
  expect(told()).toEqual([true, false]);
  act(() => attention.sound.write(true));
  expect(told()).toEqual([true, true]);
  act(() => attention.finished.write(false));
  expect(told()).toEqual([false, true]);
  unmount();
  expect(told()).toEqual([false, false]);
});

it('has Moru come out for each moment that is wanted, whether or not a notice is, and for long work alone', () => {
  const comesOut = () => forClosedWindow().comesOut;
  const { unmount } = render(<AgentAttentionWatcher runs={{} as never} />);
  expect(comesOut()).toEqual({ forWaits: true, forFailures: true, afterWorkMinutes: 15, forNews: true, forShows: true });
  act(() => {
    finishedAfter.write(5);
    attention.waiting.write(false);
    attention.systemNotification.write(false);
  });
  expect(comesOut()).toEqual({ forWaits: false, forFailures: true, afterWorkMinutes: 5, forNews: true, forShows: true });
  act(() => attention.finished.write(false));
  expect(comesOut().afterWorkMinutes).toBeNull();
  act(() => attention.moruNews.write(false));
  expect(comesOut().forNews).toBe(false);
  act(() => attention.moru.write(false));
  expect(comesOut()).toEqual(STAYS_IN);
  act(() => attention.moru.write(true));
  unmount();
  expect(comesOut()).toEqual(STAYS_IN);
});
