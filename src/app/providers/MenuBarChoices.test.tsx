import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { planUsePreference } from '@/shared/lib/preferences/plan-use-preference';
import { writeLoadRead, writeSessionListRead } from '@/shared/lib/preferences/work-status-preferences';

import { MenuBarChoices } from './MenuBarChoices';

const tell = vi.hoisted(() => ({
  list: vi.fn((_on: boolean) => Promise.resolve()),
  load: vi.fn((_on: boolean) => Promise.resolve()),
  planUse: vi.fn((_on: boolean) => Promise.resolve()),
}));
const report = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/work-status/tauri-work-status', () => ({ setAgentSessionsRead: tell.list, setLoadAllowed: tell.load }));
vi.mock('@/shared/lib/menu-bar/tauri-plan-use', () => ({ setPlanUseRead: tell.planUse }));
vi.mock('@/shared/lib/failures/report-webview-error', () => ({ reportWebviewError: report }));

afterEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe.each([
  { name: 'session list choice', told: tell.list, other: tell.load, write: writeSessionListRead },
  { name: 'load choice', told: tell.load, other: tell.list, write: writeLoadRead },
  { name: 'plan use choice', told: tell.planUse, other: tell.load, write: planUsePreference.write },
])('the $name', ({ name, told, other, write }) => {
  it('is told at the start and each time it changes, on whatever screen', () => {
    render(<MenuBarChoices />);
    expect(told.mock.calls).toEqual([[true]]);
    act(() => write(false));
    expect(told.mock.calls).toEqual([[true], [false]]);
    expect(other.mock.calls).toEqual([[true]]);
  });

  it('is reported where it did not reach Rust', async () => {
    const lost = new Error('no answer');
    told.mockRejectedValueOnce(lost);
    await act(async () => void render(<MenuBarChoices />));
    expect(report).toHaveBeenCalledWith('error', lost, name);
  });
});
