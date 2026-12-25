/**
 * A pressed "Add to Atlas" link reaching the page: the router goes to the form it names and the
 * document stays, and the open folder with it.
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { emit } from '@tauri-apps/api/event';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { useEffect, useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../messages/en.json';
import { ConnectorsPanel, useVaultConnectors } from '@/features/mcp-connectors';
import { Dialog } from '@/shared/ui';
import { renderInAppRouter } from '@/tests/helpers/app-router';

import { InstallLinkArrivals } from './InstallLinkArrivals';

const payloadOf = (name: string) => btoa(JSON.stringify({ name, command: '/opt/homebrew/bin/npx', args: ['-y', name] }));
const addressOf = (payload: string) => `/mcp/?tab=connectors&install=${payload}`;

/** Rust's side: one waiting address, handed over once. */
let waiting: string | null;
const screenMounts = vi.fn();

async function press(payload: string) {
  waiting = addressOf(payload);
  await act(() => emit('install-link-waiting'));
}

const emptyFolder = {
  getDirectoryHandle: async () => {
    throw new DOMException('not found', 'NotFoundError');
  },
} as unknown as FileSystemDirectoryHandle;

function Screen() {
  const store = useVaultConnectors(emptyFolder);
  const [otherOpen, setOtherOpen] = useState(false);
  useEffect(() => screenMounts(), []);
  return (
    <>
      <button type="button" onClick={() => setOtherOpen(true)}>Open another dialog</button>
      <Dialog open={otherOpen} onClose={() => setOtherOpen(false)} aria-label="Another" testId="other-dialog">
        <button type="button">Inside</button>
      </Dialog>
      <ConnectorsPanel handle={emptyFolder} store={store} openFolderAction={null} />
    </>
  );
}

const open = () =>
  renderInAppRouter(
    <IntlProvider locale="en" messages={en}>
      <InstallLinkArrivals />
      <Screen />
    </IntlProvider>,
    { address: '/ko/topology/?p=concept' },
  );

beforeEach(() => {
  waiting = null;
  screenMounts.mockClear();
  (globalThis as { isTauri?: boolean }).isTauri = true;
  mockIPC(
    (command) => {
      if (command !== 'take_install_link') return null;
      const address = waiting;
      waiting = null;
      return address;
    },
    { shouldMockEvents: true },
  );
});

afterEach(() => {
  // Detaches the listener while the mocked event bridge still stands.
  cleanup();
  clearMocks();
  delete (globalThis as { isTauri?: boolean }).isTauri;
});

describe('an "Add to Atlas" link', () => {
  it('that started the app opens its form once the page is up, in the language on screen', async () => {
    waiting = addressOf(payloadOf('notion'));
    const { router } = await open();

    expect(await screen.findByTestId('connectors-custom-name')).toHaveValue('notion');
    expect(router.state.location.pathname).toBe('/ko/mcp/');
    expect(router.state.location.search).toEqual({ tab: 'connectors', install: payloadOf('notion') });
  });

  it('pressed while the app runs moves the router and keeps the document', async () => {
    const { router, history } = await open();
    expect(screen.queryByTestId('connectors-add-dialog')).toBeNull();

    await press(payloadOf('notion'));

    expect(await screen.findByTestId('connectors-custom-name')).toHaveValue('notion');
    expect(screenMounts).toHaveBeenCalledTimes(1);
    history.back();
    await waitFor(() => expect(router.state.location.href).toBe('/ko/topology/?p=concept'));
  });

  it('pressed while a dialog is open replaces that dialog with its form', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Open another dialog' }));
    await screen.findByTestId('other-dialog');

    await press(payloadOf('notion'));

    expect(await screen.findByTestId('connectors-custom-name')).toHaveValue('notion');
    await waitFor(() => expect(screen.queryByTestId('other-dialog')).toBeNull());
  });

  it('pressed over the form of another link shows the new one', async () => {
    await open();
    await press(payloadOf('notion'));
    await waitFor(() => expect(screen.getByTestId('connectors-custom-name')).toHaveValue('notion'));
    await press(payloadOf('linear'));
    await waitFor(() => expect(screen.getByTestId('connectors-custom-name')).toHaveValue('linear'));
  });

  it('keeps a percent-encoded payload as the address carried it', async () => {
    const { router } = await open();
    await press(encodeURIComponent(payloadOf('notion')));
    await waitFor(() => expect((router.state.location.search as { install?: string }).install).toBe(payloadOf('notion')));
  });
});

describe('a line pressed in the menu bar', () => {
  it('opens its screen, and Back returns to where the person was', async () => {
    const { router, history } = await open();
    waiting = '/for-you/';
    await act(() => emit('install-link-waiting'));

    await waitFor(() => expect(router.state.location.pathname).toBe('/ko/for-you/'));
    expect(screenMounts).toHaveBeenCalledTimes(1);
    history.back();
    await waitFor(() => expect(router.state.location.href).toBe('/ko/topology/?p=concept'));
  });

  it('pressed twice leaves one step to go back', async () => {
    const { router, history } = await open();
    for (const _press of [1, 2]) {
      waiting = '/work-status/';
      await act(() => emit('install-link-waiting'));
      await waitFor(() => expect(router.state.location.pathname).toBe('/ko/work-status/'));
    }
    history.back();
    await waitFor(() => expect(router.state.location.href).toBe('/ko/topology/?p=concept'));
  });
});
