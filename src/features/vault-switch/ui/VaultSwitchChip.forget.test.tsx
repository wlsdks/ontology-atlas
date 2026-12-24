import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { FoldersNotForgotten } from '@/entities/vault-session';
import enMessages from '../../../../messages/en.json';
import { VaultSwitchChip } from './VaultSwitchChip';

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }));
const vault = vi.hoisted(() => ({
  example: false, status: 'loaded', handle: { kind: 'directory', name: 'shop' }, manifest: { docs: [] }, recentVaults: [] as unknown[],
  open: vi.fn(), openRecent: vi.fn(), forgetRecent: vi.fn(), close: vi.fn(),
}));

vi.mock('@/shared/ui/toast/toast', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/ui/toast/toast')>()),
  useToast: () => toast,
}));
vi.mock('@/entities/vault-session/model/vault-provider/LocalVaultProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session/model/vault-provider/LocalVaultProvider')>()),
  useLocalVault: () => vault,
}));
vi.mock('../model/use-recent-vault-reachability', () => ({
  useRecentVaultReachability: () => ({ '/Users/dana/atlas': 'ready' }),
}));

const atlas: LocalFsHandleRecord = {
  id: 'recent:atlas',
  handle: { kind: 'directory', name: 'atlas' } as unknown as FileSystemDirectoryHandle,
  desktopRootPath: '/Users/dana/atlas',
  name: 'atlas',
  createdAt: 1,
  lastAccessedAt: 1,
};

function pressForget() {
  vault.recentVaults = [atlas];
  render(<IntlProvider locale="en" messages={enMessages} timeZone="UTC"><VaultSwitchChip place="map" /></IntlProvider>);
  fireEvent.click(screen.getByTestId('vault-switch-chip'));
  fireEvent.click(screen.getByTestId('recent-vault-forget'));
}

beforeEach(() => {
  toast.show.mockReset();
  vault.forgetRecent.mockReset();
});

describe('a folder the switcher could not take off the list', () => {
  it('names the newer Atlas that keeps the list', async () => {
    vault.forgetRecent.mockRejectedValue(new FoldersNotForgotten({ onNewerList: [atlas], others: [] }));
    pressForget();
    await waitFor(() => expect(toast.show).toHaveBeenCalledWith(
      'A newer Atlas saved the folder list, so this Atlas cannot take atlas off it. Take it off in that Atlas.', 'warning',
    ));
  });

  it('says it is still listed for any other reason', async () => {
    vault.forgetRecent.mockRejectedValue(new Error('store locked'));
    pressForget();
    await waitFor(() => expect(toast.show).toHaveBeenCalledWith('Could not remove atlas from the list. Try again.', 'warning'));
  });
});
