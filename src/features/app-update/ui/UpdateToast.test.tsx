import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';
import { DISMISSED_VERSION_KEY } from '../model/update-state';
import { UpdateToast } from './UpdateToast';

const check = vi.fn();

vi.mock('@/shared/lib/desktop-shell/desktop-shell', () => ({
  isDesktopShell: () => true,
}));

vi.mock('@tauri-apps/plugin-updater', () => ({
  check: (...args: unknown[]) => check(...args),
}));

vi.mock('@tauri-apps/plugin-process', () => ({
  relaunch: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  check.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/**
 * The card driven by the real updater session, wired as the app shell wires it: which put-off
 * version is remembered as declined decides whether a later update is ever offered again.
 */
describe('UpdateToast through the updater session', () => {
  let context: typeof import('../model/app-update-context');

  beforeEach(async () => {
    vi.resetModules();
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('MacIntel');
    context = await import('../model/app-update-context');
  });

  function Surface() {
    const update = context.useAppUpdateContext();
    if (!update) return null;
    return (
      <UpdateToast
        phase={update.phase}
        hidden={update.noticeHidden}
        onInstall={update.install}
        onRestart={update.restart}
        onDismiss={update.dismiss}
        onHide={update.hide}
      />
    );
  }

  async function mountWithOffer(version: string, downloadAndInstall = vi.fn()) {
    check.mockResolvedValue({ version, body: null, downloadAndInstall });
    render(
      <IntlProvider locale="ko" messages={ko}>
        <context.AppUpdateProvider>
          <Surface />
        </context.AppUpdateProvider>
      </IntlProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    return screen.getByTestId('app-update-toast');
  }

  it('takes a hidden download off screen without remembering its version as declined', async () => {
    const downloadAndInstall = vi.fn((onEvent: (event: unknown) => void) => {
      onEvent({ event: 'Started', data: { contentLength: 10 } });
      onEvent({ event: 'Progress', data: { chunkLength: 4 } });
      return new Promise<never>(() => {});
    });
    const card = await mountWithOffer('2.1.0', downloadAndInstall);
    await act(async () => {
      fireEvent.click(within(card).getByRole('button', { name: ko.appUpdate.install }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('app-update-toast')).toHaveAttribute('data-phase', 'downloading');

    fireEvent.click(screen.getByRole('button', { name: ko.appUpdate.hide }));
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.queryByTestId('app-update-toast')).not.toBeInTheDocument();
    expect(window.localStorage.getItem(DISMISSED_VERSION_KEY)).toBeNull();
  });

  it('remembers a version put off with Later', async () => {
    const card = await mountWithOffer('2.1.0');
    fireEvent.click(within(card).getByRole('button', { name: ko.appUpdate.dismiss }));
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.queryByTestId('app-update-toast')).not.toBeInTheDocument();
    expect(window.localStorage.getItem(DISMISSED_VERSION_KEY)).toBe('2.1.0');
  });
});
