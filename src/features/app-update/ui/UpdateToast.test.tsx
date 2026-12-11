import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';
import { DISMISSED_VERSION_KEY, type UpdatePhase } from '../model/update-state';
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

const handlers = {
  onInstall: vi.fn(),
  onRestart: vi.fn(),
  onDismiss: vi.fn(),
  onHide: vi.fn(),
};

function renderPhase(phase: UpdatePhase) {
  return render(
    <IntlProvider locale="ko" messages={ko}>
      <UpdateToast phase={phase} {...handlers} />
    </IntlProvider>,
  );
}

const moru = () => screen.getByTestId('brand-waiting-mark');

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  for (const handler of Object.values(handlers)) handler.mockReset();
  check.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('UpdateToast', () => {
  it.each<[string, UpdatePhase]>([
    ['idle', { kind: 'idle' }],
    ['checking', { kind: 'checking' }],
    ['current', { kind: 'current' }],
    ['a failed check that already lives in Settings', { kind: 'failed', operation: 'check', message: 'remote 404' }],
  ])('draws nothing for %s but keeps the live region mounted', (_, phase) => {
    renderPhase(phase);
    expect(screen.queryByTestId('app-update-toast')).not.toBeInTheDocument();
    expect(screen.getByTestId('app-update-live')).toHaveAttribute('aria-live', 'polite');
  });

  it('offers a new version with the greeting, then rests on the waiting loop', () => {
    renderPhase({ kind: 'available', version: '2.1.0', notes: null });
    const toast = screen.getByTestId('app-update-toast');
    expect(toast).toHaveTextContent('2.1.0 버전이 나왔어요');
    expect(toast).toHaveTextContent(ko.appUpdate.availableBody);
    expect(moru()).toHaveAttribute('data-moru-motion', 'greeting');
    expect(moru(), 'Moru moved before the card landed').toHaveAttribute('data-waiting-motion', 'still');

    fireEvent.click(within(toast).getByRole('button', { name: ko.appUpdate.install }));
    expect(handlers.onInstall).toHaveBeenCalledTimes(1);
    fireEvent.click(within(toast).getByRole('button', { name: ko.appUpdate.dismiss }));
    expect(handlers.onDismiss).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(1_000));
    fireEvent.animationEnd(moru());
    expect(moru()).toHaveAttribute('data-moru-motion', 'waiting');
  });

  it('shows a download with a real progress bar and Moru dancing', () => {
    renderPhase({ kind: 'downloading', version: '2.1.0', received: 6 * 1024 * 1024, total: 24 * 1024 * 1024 });
    const toast = screen.getByTestId('app-update-toast');
    expect(toast).toHaveTextContent('2.1.0 내려받는 중');
    expect(toast).toHaveTextContent('25% · 6.0 / 24.0 MB');
    expect(within(toast).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    expect(moru()).toHaveAttribute('data-moru-motion', 'flipper-groove');
    expect(within(toast).queryByTestId('app-update-action')).not.toBeInTheDocument();
  });

  it('draws the fill moved, not stretched, to the received share', () => {
    renderPhase({ kind: 'downloading', version: '2.1.0', received: 9, total: 36 });
    expect(screen.getByTestId('app-update-fill').style.translate).toBe('-75% 0');
  });

  it('mounts a fresh fill when the size becomes known, so it never sweeps in from full', () => {
    const view = renderPhase({ kind: 'downloading', version: '2.1.0', received: 0, total: null });
    const sweep = within(screen.getByRole('progressbar')).getByText('', { selector: 'span' });
    view.rerender(
      <IntlProvider locale="ko" messages={ko}>
        <UpdateToast phase={{ kind: 'downloading', version: '2.1.0', received: 1, total: 36 }} {...handlers} />
      </IntlProvider>,
    );
    expect(screen.getByTestId('app-update-fill'), 'the sweep element was reused and transitions from no offset').not.toBe(sweep);
  });

  it('hands one state to the next inside the same card, then drops the old one', () => {
    const view = renderPhase({ kind: 'available', version: '2.1.0', notes: null });
    const card = screen.getByTestId('app-update-toast');
    view.rerender(
      <IntlProvider locale="ko" messages={ko}>
        <UpdateToast phase={{ kind: 'downloading', version: '2.1.0', received: 0, total: 10 }} {...handlers} />
      </IntlProvider>,
    );
    expect(screen.getByTestId('app-update-toast'), 'the card was replaced, so its box jumps').toBe(card);
    expect(card).toHaveAttribute('data-phase', 'downloading');
    const leaving = card.querySelector('[data-update-layer="leaving"]');
    expect(leaving, 'the previous state vanished in one frame').toHaveTextContent('2.1.0 버전이 나왔어요');
    expect(leaving).toHaveAttribute('inert');

    act(() => vi.advanceTimersByTime(1_000));
    expect(card.querySelector('[data-update-layer="leaving"]')).toBeNull();
  });

  it('fades the card out with its last state before it leaves', () => {
    const view = renderPhase({ kind: 'ready', version: '2.1.0' });
    view.rerender(
      <IntlProvider locale="ko" messages={ko}>
        <UpdateToast phase={{ kind: 'idle' }} {...handlers} />
      </IntlProvider>,
    );
    const card = screen.getByTestId('app-update-toast');
    expect(card).toHaveAttribute('data-state', 'closed');
    expect(card).toHaveTextContent('2.1.0 준비됐어요');

    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.queryByTestId('app-update-toast')).not.toBeInTheDocument();
  });

  it('invents no percentage when the download size is unknown', () => {
    renderPhase({ kind: 'downloading', version: '2.1.0', received: 1_000, total: null });
    const toast = screen.getByTestId('app-update-toast');
    expect(toast).toHaveTextContent(ko.appUpdate.downloadingUnknown);
    expect(toast.textContent).not.toMatch(/\d+%/);
    expect(within(toast).getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
  });

  it('keeps the download figures out of the polite live region', () => {
    renderPhase({ kind: 'downloading', version: '2.1.0', received: 1, total: 2 });
    expect(screen.getByTestId('app-update-detail')).toHaveAttribute('aria-live', 'off');
  });

  it('fades a hidden card out and leaves the live region in place', () => {
    const view = renderPhase({ kind: 'downloading', version: '2.1.0', received: 1, total: 2 });
    view.rerender(
      <IntlProvider locale="ko" messages={ko}>
        <UpdateToast phase={{ kind: 'downloading', version: '2.1.0', received: 1, total: 2 }} hidden {...handlers} />
      </IntlProvider>,
    );
    expect(screen.getByTestId('app-update-toast')).toHaveAttribute('data-state', 'closed');
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.queryByTestId('app-update-toast')).not.toBeInTheDocument();
    expect(screen.getByTestId('app-update-live')).toBeInTheDocument();
  });

  it.each([
    ['Hide', { kind: 'downloading', version: '2.1.0', received: 1, total: 2 }, ko.appUpdate.hide],
    ['Later', { kind: 'available', version: '2.1.0', notes: null }, ko.appUpdate.dismiss],
    ['Close', { kind: 'failed', operation: 'install', message: 'x' }, ko.appUpdate.close],
  ] as const)('hands focus on after %s is pressed from inside the card', (_, phase, label) => {
    const onReturnFocus = vi.fn();
    render(
      <IntlProvider locale="ko" messages={ko}>
        <UpdateToast phase={phase} {...handlers} onReturnFocus={onReturnFocus} />
      </IntlProvider>,
    );
    const button = screen.getByRole('button', { name: label });
    button.focus();
    fireEvent.click(button);
    expect(onReturnFocus).toHaveBeenCalledTimes(1);
  });
  it('asks for a restart with a finishing gesture', () => {
    renderPhase({ kind: 'ready', version: '2.1.0' });
    const toast = screen.getByTestId('app-update-toast');
    expect(toast).toHaveTextContent('2.1.0 준비됐어요');
    expect(moru()).toHaveAttribute('data-moru-motion', 'success');
    fireEvent.click(within(toast).getByRole('button', { name: ko.appUpdate.restart }));
    expect(handlers.onRestart).toHaveBeenCalledTimes(1);
  });

  it('names the macOS a skipped version needs, offers nothing to install, and closes', () => {
    renderPhase({ kind: 'unsupported', version: '2.8.0', requiredSystemVersion: '14' });
    const toast = screen.getByTestId('app-update-toast');
    expect(toast).toHaveTextContent('2.8.0 버전은 macOS 14 이상이 필요해요');
    expect(toast).toHaveTextContent(ko.appUpdate.unsupportedBody);
    expect(within(toast).queryByTestId('app-update-action')).not.toBeInTheDocument();
    fireEvent.click(within(toast).getByRole('button', { name: ko.appUpdate.close }));
    expect(handlers.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('offers a retry after an install failure and never shows the raw library error', () => {
    renderPhase({ kind: 'failed', operation: 'install', message: 'Could not fetch a valid release JSON from the remote' });
    const toast = screen.getByTestId('app-update-toast');
    expect(toast).toHaveTextContent('업데이트를 설치하지 못했어요');
    expect(toast).toHaveTextContent(ko.appUpdate.failedBody);
    expect(toast).not.toHaveTextContent('Could not fetch a valid release JSON');
    expect(moru()).toHaveAttribute('data-moru-motion', 'pondering');
    fireEvent.click(within(toast).getByRole('button', { name: ko.appUpdate.retry }));
    expect(handlers.onInstall).toHaveBeenCalledTimes(1);
    fireEvent.click(within(toast).getByRole('button', { name: ko.appUpdate.close }));
    expect(handlers.onDismiss).toHaveBeenCalledTimes(1);
  });
});

/** The card driven by the real updater session, wired as the app shell wires it. */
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

describe('UpdateToast for a Linux package build', () => {
  const command = "sudo apt install '/home/a/Downloads/ontology-atlas_2.11.0_amd64.deb'";

  it('offers to download the package and says how it installs', () => {
    renderPhase({ kind: 'available', version: '2.11.0', notes: 'Notes.', packageFormat: 'deb' });
    expect(screen.getByTestId('app-update-action')).toHaveTextContent('.deb 내려받기');
    expect(screen.getByTestId('app-update-detail')).toHaveTextContent('관리자 비밀번호');
  });

  it('shows the saved package command and copies it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderPhase({ kind: 'packageReady', version: '2.11.0', format: 'deb', path: '/home/a/Downloads/x.deb', command });
    expect(screen.getByTestId('app-update-command')).toHaveTextContent(command);
    await act(async () => {
      fireEvent.click(screen.getByTestId('app-update-action'));
    });
    expect(writeText).toHaveBeenCalledWith(command);
    expect(screen.getByTestId('app-update-action')).toHaveTextContent('복사했어요');
  });

  it.each<[string, UpdatePhase, string]>([
    [
      'a package that failed its check',
      { kind: 'failed', operation: 'install', message: 'x', recovery: { kind: 'package', format: 'rpm', version: '2.11.0' } },
      '.rpm',
    ],
    [
      'an AppImage it could not replace',
      { kind: 'failed', operation: 'install', message: 'x', recovery: { kind: 'appImage', path: '/opt/Atlas.AppImage', version: '2.11.0' } },
      '/opt/Atlas.AppImage',
    ],
  ])('names what to do next for %s', (_, phase, named) => {
    renderPhase(phase);
    expect(screen.getByTestId('app-update-detail')).toHaveTextContent(named);
    expect(screen.getByTestId('app-update-detail')).toHaveTextContent('2.11.0');
    expect(screen.getByTestId('app-update-action')).toHaveTextContent('다시 시도');
  });
});
