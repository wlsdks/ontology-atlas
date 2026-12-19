import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import { ABOUT_CATALOG } from '../../model/catalog/about';
import { AboutPane } from './AboutPane';

const push = vi.fn();
const requestShortcutSheet = vi.fn(() => true);

vi.mock('@/shared/lib/desktop-shell/desktop-shell', () => ({
  isDesktopShell: () => true,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push }) };
});

vi.mock('@/shared/lib/keyboard/surface-requests', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/keyboard/surface-requests')>()),
  requestShortcutSheet: () => requestShortcutSheet(),
}));

vi.mock('@/entities/vault-session', () => {
  const readVault = () => ({
    status: 'loaded',
    manifest: {
      docs: [
        { slug: 'project', frontmatter: { kind: 'project', title: 'Private Name' } },
        { slug: 'capabilities/search', frontmatter: { kind: 'capability' } },
      ],
    },
  });
  return {
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});

vi.mock('@tauri-apps/api/app', () => ({
  getVersion: () => Promise.resolve('1.4.0'),
}));

vi.mock('@/features/app-update', () => ({
  useAppUpdateContext: () => ({
    phase: { kind: 'idle' },
    checkNow: vi.fn(),
    install: vi.fn(),
    restart: vi.fn(),
    dismiss: vi.fn(),
  }),
  readUpdateMemory: () => ({ lastCheckedAt: null, dismissedVersion: null }),
  useUpdateAutoCheck: () => 'on',
  writeUpdateAutoCheck: vi.fn(),
  updateAutoCheckPreference: { fallback: 'on', read: () => 'on', write: vi.fn(), subscribe: () => () => undefined },
}));

const onLeave = vi.fn();

function renderPane() {
  return render(
    <IntlProvider locale="en" messages={en}>
      <AboutPane onLeave={onLeave} />
    </IntlProvider>,
  );
}

function drawnIds(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[data-setting-id]')).map(
    (node) => node.getAttribute('data-setting-id') ?? '',
  );
}

beforeEach(() => {
  push.mockClear();
  onLeave.mockClear();
  requestShortcutSheet.mockClear();
});

describe('AboutPane', () => {
  it('draws every catalog entry in the app', () => {
    const { container } = renderPane();
    expect(drawnIds(container).sort()).toEqual(ABOUT_CATALOG.map((entry) => entry.id).sort());
  });

  it('closes the sheet before leaving for the changelog', () => {
    renderPane();
    fireEvent.click(screen.getByTestId('app-settings-about-whats-new'));
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]?.[0]).toContain('/changelog');
  });

  it('closes the sheet and asks for the shortcut sheet', () => {
    renderPane();
    fireEvent.click(screen.getByTestId('app-settings-about-shortcuts-open'));
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(requestShortcutSheet).toHaveBeenCalledTimes(1);
  });

  it('opens the source in a new tab', () => {
    renderPane();
    const link = screen.getByTestId('app-settings-about-source-link');
    expect(link).toHaveAttribute('href', 'https://github.com/wlsdks/ontology-atlas');
    expect(link).toHaveAttribute('target', '_blank');
  });


  it('reads the licence file only when its dialog opens', async () => {
    const fetchMock = vi.fn((_input: string) =>
      Promise.resolve({ ok: true, text: () => Promise.resolve('MIT License') } as Response),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderPane();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('app-settings-about-licences-open'));
    expect(await screen.findByText('MIT License')).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/third-party-licenses\.txt$/);
    vi.unstubAllGlobals();
  });

});
