import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import enMessages from '../../../../messages/en.json';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { waitFor } from '@/tests/helpers/wait-for';
import { AppSettingsMenu } from './AppSettingsMenu';

const native = vi.hoisted(() => ({ pickTauriVaultDirectory: vi.fn() }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-location')>()),
  ...native,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-note-texts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-note-texts')>()),
  readNoteTexts: async (texts: readonly string[]) => texts.map(() => ({ frontmatter: { kind: 'capability', slug: 'login', title: 'Login' }, firstHeading: 'Login' })),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-edit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-edit')>()),
  editorSlug: async (name: string) => name,
}));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { navigateRecorder } = await import('@/tests/helpers/navigate-recorder');
  return { ...(await importOriginal<typeof import('@tanstack/react-router')>()), useNavigate: () => navigateRecorder({ push: vi.fn() }) };
});

const CONCEPT = '---\nuid: 22222222-2222-4222-8222-222222222222\nslug: login\nkind: capability\ntitle: Login\n---\n\n# Login\n';

/** A folder to bring concepts in from, as the native picker hands it over. */
const otherFolder = {
  kind: 'directory',
  name: 'auth',
  async *values() {
    yield { kind: 'file', name: 'login.md', getFile: async () => ({ text: async () => CONCEPT }) };
  },
};

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  native.pickTauriVaultDirectory.mockResolvedValue(otherFolder);
});
afterEach(() => vi.unstubAllGlobals());

it('closes the import preview alone on Escape, and the preview holds the keyboard while it is open', async () => {
  const vault = {
    status: 'loaded', handle: { kind: 'directory', name: 'shop' }, manifest: { docs: [] }, recentVaults: [], example: false,
    createDoc: vi.fn(), deleteDoc: vi.fn(), open: vi.fn(), refresh: vi.fn(),
  } as unknown as FixedVault;
  render(
    <FixedLocalVault vault={vault}>
      <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
        <AppSettingsMenu mode="local" />
      </IntlProvider>
    </FixedLocalVault>,
  );
  const gear = screen.getByTestId('app-settings-trigger');
  fireEvent.click(gear);
  fireEvent.click(screen.getByTestId('app-settings-nav-workspace'));
  const opener = screen.getByTestId('block-import-open');
  act(() => opener.focus());
  fireEvent.click(opener);
  const preview = await screen.findByTestId('block-import-dialog');

  const held = preview.contains(document.activeElement);
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

  expect(gear, 'Settings stays open behind the preview').toHaveAttribute('aria-expanded', 'true');
  await waitFor(() => expect(screen.queryByTestId('block-import-dialog')).toBeNull());
  expect(held, 'the preview took the keyboard when it opened').toBe(true);
  expect(opener).toHaveFocus();
});
