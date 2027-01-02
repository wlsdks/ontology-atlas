import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { FoldersNotForgotten } from '@/entities/vault-session';
import { folderHolds } from '@/shared/lib/agent-chat/folder-holds';
import enMessages from '../../../../messages/en.json';
import { VaultSwitchChip } from './VaultSwitchChip';

const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }));
const vault = vi.hoisted(() => ({
  example: false, status: 'loaded', handle: { kind: 'directory', name: 'shop' } as { kind: string; name: string; rootPath?: string }, manifest: { docs: [] }, recentVaults: [] as unknown[],
  open: vi.fn(), openRecent: vi.fn(), forgetRecent: vi.fn(), tellRemovals: vi.fn(), close: vi.fn(),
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

async function pressForget() {
  vault.recentVaults = [atlas];
  render(<IntlProvider locale="en" messages={enMessages} timeZone="UTC"><VaultSwitchChip /></IntlProvider>);
  fireEvent.click(screen.getByTestId('vault-switch-chip'));
  const forget = screen.getByTestId('recent-vault-forget');
  await act(async () => { fireEvent.click(forget); });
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
  vault.tellRemovals.mockReset().mockResolvedValue({ removals: [{ maps: [], pausedMaps: [], codeFolders: [], unchecked: false }], unlisted: 0, undoLeft: false });
  vault.handle = { kind: 'directory', name: 'shop' };
});

describe('a folder the switcher could not take off the list', () => {
  it('names the newer Atlas that keeps the list', async () => {
    vault.forgetRecent.mockRejectedValue(new FoldersNotForgotten({ onNewerList: [atlas], others: [] }));
    await pressForget();
    await waitFor(() => expect(toast.show).toHaveBeenCalledWith(
      'A newer Atlas saved the folder list, so this Atlas cannot take atlas off it. Take it off in that Atlas.', 'warning',
    ));
  });

  it('says when a folder left the list without its permission being found', async () => {
    vault.forgetRecent.mockRejectedValue(new FoldersNotForgotten({ onNewerList: [], others: [], permissionNotFound: [atlas] }));
    await pressForget();
    await waitFor(() => expect(toast.show).toHaveBeenCalledWith(
      'atlas is off the list, but Atlas could not find the permission it had for it, so it took none back.', 'warning',
    ));
  });

  const openMenu = () => {
    vault.recentVaults = [atlas];
    render(<IntlProvider locale="en" messages={enMessages} timeZone="UTC"><VaultSwitchChip /></IntlProvider>);
    fireEvent.click(screen.getByTestId('vault-switch-chip'));
    return screen.getByTestId('recent-vault-forget');
  };

  it('takes no second press until the app has said what goes with the folder', async () => {
    let answer: (told: unknown) => void = () => undefined;
    vault.tellRemovals.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const forget = openMenu();
    fireEvent.click(forget);
    expect(screen.getByTestId('recent-vault-forget-question')).toHaveTextContent(enMessages.settingsFolder.recentForgetChecking);
    fireEvent.click(forget);
    expect(vault.forgetRecent).not.toHaveBeenCalled();

    await act(async () => answer({ removals: [{ maps: ['/work/shop/docs/ontology'], pausedMaps: [], codeFolders: ['/work/code'], unchecked: true }], unlisted: 0, undoLeft: false }));
    expect(vault.tellRemovals).toHaveBeenCalledExactlyOnceWith([[atlas]]);
    const question = screen.getByTestId('recent-vault-forget-question');
    expect(question).toHaveTextContent('shop/docs/ontology stays on the list, but no new agent chat starts there until you choose the code folder again or restart Atlas');
    expect(question).toHaveTextContent('After a restart Atlas can no longer read the code in work/code');
    expect(question).toHaveTextContent(enMessages.settingsFolder.recentForgetUnchecked);
    fireEvent.click(forget);
    expect(vault.forgetRecent).toHaveBeenCalledOnce();
  });

  it.each([
    ['could not tell', () => vault.tellRemovals.mockResolvedValue('untold')],
    ['failed', () => vault.tellRemovals.mockRejectedValue(new Error('store locked'))],
  ])('says it could not check when the app %s', async (_, answer) => {
    answer();
    const forget = openMenu();
    await act(async () => { fireEvent.click(forget); });
    expect(screen.getByTestId('recent-vault-forget-question')).toHaveTextContent(enMessages.settingsFolder.recentForgetUnchecked);
  });

  it('says that an agent at work in any project of a picked folder stops', async () => {
    const project = { ...atlas, id: 'recent:shop', desktopRootPath: '/Users/dana/dev/shop' };
    const choice = { folder: '/Users/dana/dev', name: 'dev', count: 2, alsoIn: [], records: [atlas, project] };
    vault.recentVaults = [{ ...atlas, choice }];
    folderHolds.tell('test', [{ key: 'talk', folder: project.desktopRootPath, waiting: false, stop: null, yields: true }]);
    render(<IntlProvider locale="en" messages={enMessages} timeZone="UTC"><VaultSwitchChip /></IntlProvider>);
    fireEvent.click(screen.getByTestId('vault-switch-chip'));
    await act(async () => { fireEvent.click(screen.getByTestId('recent-vault-forget')); });
    expect(screen.getByTestId('recent-vault-forget-question')).toHaveTextContent(enMessages.settingsFolder.recentForgetStopsWork);
    folderHolds.tell('test', []);
  });

  it.each([
    ['the folder itself', '/Users/dana/atlas', {}],
    ['a map that loses its code', '/work/shop/atlas', { maps: ['/work/shop/atlas'] }],
    ['a map whose code left and can still be read', '/work/shop/atlas', { pausedMaps: ['/work/shop/atlas'] }],
  ])('says that an agent at work stops with %s, and nothing of one elsewhere', async (_, folder, taken) => {
    vault.tellRemovals.mockResolvedValue({ removals: [{ maps: [], pausedMaps: [], codeFolders: [], unchecked: false, ...taken }], unlisted: 0, undoLeft: false });
    const hold = { key: 'talk', waiting: false, stop: null, yields: true };
    const asked = async (at: string) => {
      folderHolds.tell('test', [{ ...hold, folder: at }]);
      const forget = openMenu();
      await act(async () => { fireEvent.click(forget); });
      const said = screen.queryByTestId('recent-vault-forget-question')?.textContent ?? '';
      cleanup();
      folderHolds.tell('test', []);
      return said;
    };
    expect(await asked(folder)).toContain(enMessages.settingsFolder.recentForgetStopsWork);
    expect(await asked('/work/other')).not.toContain(enMessages.settingsFolder.recentForgetStopsWork);
  });

  it('asks under the row, never over what the row says', async () => {
    const forget = openMenu();
    await act(async () => { fireEvent.click(forget); });
    const question = screen.getByTestId('recent-vault-forget-question');
    expect(question.className).not.toMatch(/absolute/);
    expect(screen.getByTestId('recent-vault-open').compareDocumentPosition(question)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('says it is still listed for any other reason', async () => {
    vault.forgetRecent.mockRejectedValue(new Error('store locked'));
    await pressForget();
    await waitFor(() => expect(toast.show).toHaveBeenCalledWith('Could not remove atlas from the list. Try again.', 'warning'));
  });
});
