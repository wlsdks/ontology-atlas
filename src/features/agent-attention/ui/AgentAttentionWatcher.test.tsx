import { act, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { forClosedWindow } from '../../../shared/lib/desktop-shell/closed-window';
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
