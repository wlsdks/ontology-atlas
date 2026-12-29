import { fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import { TroubleshootingSettings } from './TroubleshootingSettings';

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
      <TroubleshootingSettings />
    </IntlProvider>,
  );
}

beforeEach(() => {
  revealAppLogFolder.mockClear();
  copyText.mockClear();
});

describe('TroubleshootingSettings', () => {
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
});
