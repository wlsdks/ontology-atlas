import { fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RootEntryPage } from './RootEntryPage';

const mocks = vi.hoisted(() => ({
  isDesktopShell: false,
  vaultState: {
    handle: null as unknown,
    manifest: null as unknown,
    restoreAttempted: true,
  } as Record<string, unknown>,
}));

vi.mock('@/entities/vault-session/model/vault-provider/LocalVaultProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session/model/vault-provider/LocalVaultProvider')>()),
  useLocalVault: () => mocks.vaultState,
  useLocalVaultState: () => mocks.vaultState,
  useLocalVaultActions: () => mocks.vaultState,
}));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const original = await importOriginal<typeof import('@tanstack/react-router')>();
  const router = { history: original.createMemoryHistory({ initialEntries: ['/en/'] }) };
  return {
    ...original,
    useRouter: () => router,
    useMatch: ({ select }: { select: (match: { pathname: string }) => unknown }) => select({ pathname: '/en/' }),
    useRouterState: ({ select }: { select: (state: { location: { pathname: string } }) => unknown }) => select({ location: { pathname: '/en/' } }),
  };
});

vi.mock('use-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}));

vi.mock('@/shared/lib/desktop-shell/desktop-shell', () => ({
  isDesktopShell: () => mocks.isDesktopShell,
}));

vi.mock('@/views/first-run', () => ({
  FirstRunPage: ({ onOpenExample }: { onOpenExample?: (example: unknown) => void }) => (
    <button type="button" data-testid="first-run" onClick={() => onOpenExample?.('storefront')}>first run</button>
  ),
}));

vi.mock('@/views/home', () => ({
  HomePage: () => <div data-testid="topology-hub">topology hub</div>,
}));

describe('RootEntryPage', () => {
  beforeEach(() => {
    mocks.isDesktopShell = false;
    mocks.vaultState = { handle: null, manifest: null, restoreAttempted: true };
  });

  it('shows the map at the root for a web user with an open vault', async () => {
    mocks.vaultState = {
      handle: {} as never,
      manifest: {} as never,
      restoreAttempted: true,
    };

    render(<RootEntryPage search={{}} />);

    expect(await screen.findByTestId('topology-hub')).toBeInTheDocument();
  });

  it('keeps the neutral frame in the server-rendered root shell', () => {
    const html = renderToString(<RootEntryPage search={{}} />);

    // Until the browser knows whether this is the installed app, only the neutral frame paints.
    expect(html).toContain('data-testid="root-entry-neutral-frame"');
    expect(html).toContain('data-route-loading="true"');
  });

  it('shows the first-run surface in the desktop shell when no vault is loaded', async () => {
    mocks.isDesktopShell = true;

    render(<RootEntryPage search={{}} />);

    expect(await screen.findByTestId('first-run')).toBeInTheDocument();
  });

  it('hands the door the session that opens the example', async () => {
    mocks.isDesktopShell = true;
    const openExample = vi.fn();
    mocks.vaultState = { ...mocks.vaultState, openExample };

    render(<RootEntryPage search={{}} />);
    fireEvent.click(await screen.findByTestId('first-run'));

    expect(openExample).toHaveBeenCalledWith('storefront');
  });

  it('holds the neutral boot frame until the vault restore attempt settles', () => {
    mocks.isDesktopShell = true;
    mocks.vaultState = { handle: null, manifest: null, restoreAttempted: false };

    render(<RootEntryPage search={{}} />);

    expect(screen.queryByTestId('first-run')).not.toBeInTheDocument();
    expect(screen.getByTestId('root-entry-neutral-frame')).toBeEmptyDOMElement();
  });

  it('opens the topology hub when a vault is already loaded', async () => {
    mocks.isDesktopShell = true;
    mocks.vaultState = {
      handle: { name: 'vault' },
      manifest: { docs: [] },
      restoreAttempted: true,
    };

    render(<RootEntryPage search={{}} />);

    expect(await screen.findByTestId('topology-hub')).toBeInTheDocument();
  });

  it('drops stale restored desktop handles into first-run instead of the workspace', async () => {
    mocks.isDesktopShell = true;
    mocks.vaultState = {
      handle: { name: 'missing-vault' },
      manifest: null,
      restoreAttempted: true,
    };

    render(<RootEntryPage search={{}} />);

    expect(await screen.findByTestId('first-run')).toBeInTheDocument();
    expect(screen.queryByTestId('topology-hub')).not.toBeInTheDocument();
  });
});
