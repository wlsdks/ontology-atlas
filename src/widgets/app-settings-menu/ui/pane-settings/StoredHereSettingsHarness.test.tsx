import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { HarnessImproveSettings } from '@/shared/lib/harness-improve/tauri-harness-improve';

import en from '../../../../../messages/en.json';
import { StoredHereSettingsHarness } from './StoredHereSettingsHarness';

const bridge = vi.hoisted(() => ({
  settings: null as HarnessImproveSettings | null,
  read: vi.fn(),
  setEnabled: vi.fn(async () => undefined),
  setRetention: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
  changed: null as null | (() => void),
}));

vi.mock('@/shared/lib/harness-improve/tauri-harness-improve', () => ({
  harnessImproveAvailable: () => true,
  readHarnessImproveSettings: bridge.read,
  setHarnessImproveEnabled: bridge.setEnabled,
  setHarnessImproveRetention: bridge.setRetention,
  deleteHarnessImproveHistory: bridge.remove,
  subscribeHarnessImproveChanged: (listener: () => void) => {
    bridge.changed = listener;
    return () => {
      bridge.changed = null;
    };
  },
}));

const BASE: HarnessImproveSettings = { enabled: true, retention: 'd120', interval: 'h6', totalBytes: 3 * 1024 * 1024, repoCount: 2, claudeCleanupDays: 7 };

function renderRows() {
  return render(
    <IntlProvider locale="en" messages={en}>
      <StoredHereSettingsHarness />
    </IntlProvider>,
  );
}

describe('StoredHereSettingsHarness', () => {
  beforeEach(() => {
    vi.useRealTimers();
    bridge.settings = { ...BASE };
    bridge.read.mockReset();
    bridge.read.mockImplementation(async () => {
      if (bridge.settings === null) throw new Error('no bridge');
      return { ...bridge.settings };
    });
    bridge.setEnabled.mockClear();
    bridge.setRetention.mockClear();
    bridge.remove.mockReset();
    bridge.remove.mockImplementation(async () => undefined);
  });

  it('shows the size across repositories and Claude Code retention, read only', async () => {
    renderRows();
    const history = await screen.findByTestId('app-settings-harness-history');
    expect(history).toHaveTextContent('Harness history');
    expect(history).toHaveTextContent(/3 MB for 2 repositories/);
    expect(screen.getByTestId('app-settings-harness-retention-row')).toHaveTextContent(
      'Claude Code deletes its session files after 7 days. That is your Claude Code setting; Atlas does not change it.',
    );
  });

  it('says Claude Code keeps its default when no setting is found', async () => {
    bridge.settings = { ...BASE, claudeCleanupDays: null };
    renderRows();
    expect(await screen.findByTestId('app-settings-harness-retention-row')).toHaveTextContent('after 30 days, its default');
  });

  it('offers four retention choices and sends the one picked', async () => {
    renderRows();
    const control = await screen.findByTestId('app-settings-harness-retention');
    const labels = within(control).getAllByRole('radio').map((option) => option.textContent);
    expect(labels).toEqual(['30 days', '120 days', '1 year', 'Off']);
    bridge.settings = { ...BASE, retention: 'off' };
    fireEvent.click(screen.getByTestId('app-settings-harness-retention-off'));
    await waitFor(() => expect(bridge.setRetention).toHaveBeenCalledWith('off'));
    await waitFor(() =>
      expect(screen.getByTestId('app-settings-harness-retention-row')).toHaveTextContent(
        'Off keeps no number once Claude Code deletes its session file.',
      ),
    );
  });

  it('turns the background check off through the switch', async () => {
    renderRows();
    const control = await screen.findByTestId('app-settings-harness-switch');
    bridge.settings = { ...BASE, enabled: false };
    fireEvent.click(within(control).getByRole('radio', { name: 'Off' }));
    await waitFor(() => expect(bridge.setEnabled).toHaveBeenCalledWith(false));
  });

  it('deletes the history on the second press and says proposals still work', async () => {
    renderRows();
    const chip = await screen.findByTestId('app-settings-harness-history-delete');
    vi.useFakeTimers({ toFake: ['Date'] });
    fireEvent.click(chip);
    expect(bridge.remove).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 1_000);
    bridge.settings = { ...BASE, totalBytes: 0, repoCount: 0 };
    fireEvent.click(chip);
    vi.useRealTimers();
    await waitFor(() => expect(bridge.remove).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('app-settings-harness-history')).toHaveTextContent(
        'Deleted Harness history. Proposals still come from the session files Claude Code keeps.',
      ),
    );
    expect(screen.queryByTestId('app-settings-harness-history-delete')).toBeNull();
  });

  it('says so when Delete fails', async () => {
    bridge.remove.mockImplementation(async () => {
      throw 'unreadable';
    });
    renderRows();
    const chip = await screen.findByTestId('app-settings-harness-history-delete');
    vi.useFakeTimers({ toFake: ['Date'] });
    fireEvent.click(chip);
    vi.setSystemTime(Date.now() + 1_000);
    fireEvent.click(chip);
    vi.useRealTimers();
    await waitFor(() =>
      expect(screen.getByTestId('app-settings-harness-history')).toHaveTextContent('Could not delete Harness history. Try again.'),
    );
  });

  it('names a history under a megabyte in kB, never as 0 MB', async () => {
    bridge.settings = { ...BASE, totalBytes: 68 * 1024, repoCount: 1 };
    renderRows();
    expect(await screen.findByTestId('app-settings-harness-history')).toHaveTextContent(/68 kB for 1 repository/);
  });

  it('reads again when a check changes the history', async () => {
    renderRows();
    await screen.findByTestId('app-settings-harness-history');
    bridge.settings = { ...BASE, totalBytes: 9 * 1024 * 1024, repoCount: 3 };
    await act(async () => bridge.changed?.());
    await waitFor(() => expect(screen.getByTestId('app-settings-harness-history')).toHaveTextContent('for 3 repositories'));
  });

  it('says the history could not be read instead of showing nothing', async () => {
    bridge.settings = null;
    renderRows();
    expect(await screen.findByTestId('app-settings-harness-history')).toHaveTextContent(
      'Could not read Harness history. Open Settings again to retry.',
    );
    expect(screen.queryByTestId('app-settings-harness-switch')).toBeNull();
  });

  it('says a switch change did not save, under the switch', async () => {
    bridge.setEnabled.mockImplementationOnce(async () => {
      throw new Error('settings file locked');
    });
    renderRows();
    const control = await screen.findByTestId('app-settings-harness-switch');
    fireEvent.click(within(control).getByRole('radio', { name: 'Off' }));
    await waitFor(() =>
      expect(screen.getByTestId('app-settings-harness-switch-row')).toHaveTextContent('Could not save this change. Try again.'),
    );
    // The read after the refused save shows what the app kept.
    expect(within(control).getByRole('radio', { name: 'On' })).toBeChecked();
  });
});
