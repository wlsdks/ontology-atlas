import { fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import { ADVANCED_CATALOG } from '../../model/catalog/advanced';
import { AdvancedPane } from './AdvancedPane';

const revealAppLogFolder = vi.fn(() => Promise.resolve());
const copyText = vi.fn((_text: string) => Promise.resolve(true));

vi.mock('@/shared/lib/desktop-shell/desktop-shell', () => ({
  isDesktopShell: () => true,
}));

vi.mock('@/shared/lib/desktop-shell/tauri-app-logs', () => ({
  revealAppLogFolder: () => revealAppLogFolder(),
}));

vi.mock('@/shared/lib/clipboard/copy-text', () => ({
  copyText: (text: string) => copyText(text),
}));

vi.mock('@/entities/vault-session', async () => {
  const { countedFolder } = await import('@/tests/helpers/ontology-through-rust');
  const manifest = await countedFolder(
    { slug: 'project', frontmatter: { kind: 'project', title: 'Private Name' } },
    { slug: 'capabilities/search', frontmatter: { kind: 'capability' } },
  );
  const readVault = () => ({
    status: 'loaded',
    manifest,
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

const copy = en.settingsAbout;

function renderPane() {
  return render(
    <IntlProvider locale="en" messages={en}>
      <AdvancedPane />
    </IntlProvider>,
  );
}

beforeEach(() => {
  revealAppLogFolder.mockClear();
  copyText.mockClear();
});

describe('AdvancedPane', () => {
  it('draws every catalog entry it owns', () => {
    const { container } = renderPane();
    const drawn = Array.from(container.querySelectorAll('[data-setting-id]')).map((node) => node.getAttribute('data-setting-id'));
    expect(drawn.sort()).toEqual(ADVANCED_CATALOG.map((entry) => entry.id).sort());
  });

  it('reads the frame meter On before Off and turns it on', () => {
    renderPane();
    const options = screen.getByTestId('app-settings-frame-meter-switch').querySelectorAll('[role="radio"]');
    expect([...options].map((option) => option.textContent)).toEqual([en.nav.settingsMenu.frameMeterOn, en.nav.settingsMenu.frameMeterOff]);
    fireEvent.click(options[0]!);
    expect(options[0]).toHaveAttribute('aria-checked', 'true');
  });

  it('previews diagnostics without a folder name or path, then copies what it showed', async () => {
    renderPane();
    expect(screen.queryByTestId('app-settings-about-diagnostics-text')).toBeNull();
    fireEvent.click(screen.getByTestId('app-settings-about-diagnostics-preview'));
    const preview = screen.getByTestId('app-settings-about-diagnostics-text');
    await waitFor(() => expect(preview).toHaveTextContent('1.4.0'));
    expect(preview).toHaveTextContent('2 concepts');
    expect(preview).toHaveTextContent(`${copy.diagnostic.language}: en`);
    expect(preview.textContent).not.toContain('Private Name');
    expect(preview.textContent).not.toMatch(/\/Users\//);
    fireEvent.click(screen.getByTestId('app-settings-about-diagnostics-copy'));
    await waitFor(() => expect(copyText).toHaveBeenCalledTimes(1));
    expect(preview.querySelector('pre')?.textContent).toBe(copyText.mock.calls[0]?.[0]);
  });

  it('reveals the log folder in the app and says when it could not', async () => {
    revealAppLogFolder.mockImplementationOnce(() => Promise.reject(new Error('denied')));
    renderPane();
    fireEvent.click(screen.getByTestId('app-settings-about-logs-open'));
    expect(revealAppLogFolder).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(copy.logsFailed)).toBeInTheDocument();
  });
});
