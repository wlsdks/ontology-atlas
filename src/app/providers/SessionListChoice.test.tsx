import { act, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { writeSessionListRead } from '@/shared/lib/preferences/work-status-preferences';

import { SessionListChoice } from './SessionListChoice';

const tell = vi.hoisted(() => vi.fn((_on: boolean) => Promise.resolve()));
const report = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/work-status/tauri-work-status', () => ({ setAgentSessionsRead: tell }));
vi.mock('@/shared/lib/failures/report-webview-error', () => ({ reportWebviewError: report }));

afterEach(() => {
  window.localStorage.clear();
  tell.mockClear();
});

it('tells Rust the choice at the start and each time it changes, on whatever screen', () => {
  render(<SessionListChoice />);
  expect(tell.mock.calls).toEqual([[true]]);
  act(() => writeSessionListRead(false));
  expect(tell.mock.calls).toEqual([[true], [false]]);
});

it('reports a choice that did not reach Rust', async () => {
  const lost = new Error('no answer');
  tell.mockRejectedValueOnce(lost);
  await act(async () => void render(<SessionListChoice />));
  expect(report).toHaveBeenCalledWith('error', lost, 'session list choice');
});
