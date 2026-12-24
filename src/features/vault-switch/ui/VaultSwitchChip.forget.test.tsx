import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { FoldersNotForgotten } from '@/entities/vault-session';
import enMessages from '../../../../messages/en.json';
import { VaultSwitchChip } from './VaultSwitchChip';

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }));
const vault = vi.hoisted(() => ({
  example: false, status: 'loaded', handle: { kind: 'directory', name: 'shop' } as { kind: string; name: string; rootPath?: string }, manifest: { docs: [] }, recentVaults: [] as unknown[],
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
  const forget = screen.getByTestId('recent-vault-forget');
  fireEvent.click(forget);
  expect(vault.forgetRecent).not.toHaveBeenCalled();
  expect(screen.getByTestId('recent-vault-forget-question')).toHaveTextContent(enMessages.settingsFolder.recentForgetArmed);
  expect(forget).toHaveAccessibleName(expect.stringContaining(enMessages.settingsFolder.recentForgetArmed));
  fireEvent.click(forget);
}

let clock = Date.parse('2026-12-24T00:00:00Z');
beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
  toast.show.mockReset();
  vault.forgetRecent.mockReset();
  vault.handle = { kind: 'directory', name: 'shop' };
});

describe('a folder the switcher could not take off the list', () => {
  it('names the newer Atlas that keeps the list', async () => {
    vault.forgetRecent.mockRejectedValue(new FoldersNotForgotten({ onNewerList: [atlas], others: [] }));
    pressForget();
    await waitFor(() => expect(toast.show).toHaveBeenCalledWith(
      'A newer Atlas saved the folder list, so this Atlas cannot take atlas off it. Take it off in that Atlas.', 'warning',
    ));
  });

  it('says when a folder left the list without its permission being found', async () => {
    vault.forgetRecent.mockRejectedValue(new FoldersNotForgotten({ onNewerList: [], others: [], permissionNotFound: [atlas] }));
    pressForget();
    await waitFor(() => expect(toast.show).toHaveBeenCalledWith(
      'atlas is off the list, but Atlas could not find the permission it had for it, so it took none back.', 'warning',
    ));
  });

  it('says beforehand that a map inside the folder stays and may lose its code', () => {
    const folder = { ...atlas, desktopRootPath: '/work/shop' };
    const inside = { ...atlas, id: 'inside', name: 'notes', desktopRootPath: '/work/shop/notes' };
    const beside = { ...atlas, id: 'beside', name: 'other', desktopRootPath: '/work/shop-2' };
    vault.recentVaults = [folder, inside, beside];
    render(<IntlProvider locale="en" messages={enMessages} timeZone="UTC"><VaultSwitchChip place="map" /></IntlProvider>);
    fireEvent.click(screen.getByTestId('vault-switch-chip'));
    const [first, second] = screen.getAllByTestId('recent-vault-forget');
    fireEvent.click(first);
    expect(screen.getByTestId('recent-vault-forget-question')).toHaveTextContent(
      'shop/notes stays, but you may have to choose its code folder again for Atlas to read the code.',
    );
    fireEvent.click(second);
    expect(screen.getAllByTestId('recent-vault-forget-question')[1]).not.toHaveTextContent('code folder');
  });

  it('counts the open map, which the menu leaves out, and names it apart from its project', () => {
    vault.recentVaults = [
      { ...atlas, name: 'shop', desktopRootPath: '/work/shop' },
      { ...atlas, id: 'open', name: 'shop', desktopRootPath: '/work/shop/atlas' },
    ];
    vault.handle = { kind: 'directory', name: 'shop', rootPath: '/work/shop/atlas' };
    render(<IntlProvider locale="en" messages={enMessages} timeZone="UTC"><VaultSwitchChip place="map" /></IntlProvider>);
    fireEvent.click(screen.getByTestId('vault-switch-chip'));
    fireEvent.click(screen.getByTestId('recent-vault-forget'));
    expect(screen.getByTestId('recent-vault-forget-question')).toHaveTextContent('shop/atlas stays, but you may have to choose');
  });

  it('names the map of a project around the folder, unless that project stays listed too', () => {
    const around = '/work';
    const removed = { ...atlas, desktopRootPath: `${around}/shop/atlas` };
    const map = { ...atlas, id: 'map', name: 'work map', desktopRootPath: `${around}/atlas` };
    const notes = { ...atlas, id: 'notes', name: 'notes', desktopRootPath: `${around}/notes` };
    const project = { ...atlas, id: 'project', name: 'work', desktopRootPath: around };
    const question = (recent: typeof vault.recentVaults) => {
      vault.recentVaults = recent;
      const { unmount } = render(<IntlProvider locale="en" messages={enMessages} timeZone="UTC"><VaultSwitchChip place="map" /></IntlProvider>);
      fireEvent.click(screen.getByTestId('vault-switch-chip'));
      fireEvent.click(screen.getAllByTestId('recent-vault-forget')[0]);
      const text = screen.getByTestId('recent-vault-forget-question').textContent;
      unmount();
      return text;
    };
    expect(question([removed, map, notes])).toContain('work/atlas stays, but you may have to choose its code folder again');
    expect(question([removed, map, project])).not.toContain('code folder');
  });

  it('says it is still listed for any other reason', async () => {
    vault.forgetRecent.mockRejectedValue(new Error('store locked'));
    pressForget();
    await waitFor(() => expect(toast.show).toHaveBeenCalledWith('Could not remove atlas from the list. Try again.', 'warning'));
  });
});
