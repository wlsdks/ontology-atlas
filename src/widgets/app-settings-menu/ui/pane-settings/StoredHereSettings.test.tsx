import { act, fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import type { VaultIndexUpdate } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';
import { StoredHereSettings } from './StoredHereSettings';

const bridge = vi.hoisted(() => ({
  rootPath: '/vaults/atlas' as string | null,
  indexSwitch: 'on' as 'on' | 'off',
  clear: vi.fn(),
  status: vi.fn(),
  sync: vi.fn(async () => null),
  listener: null as null | ((update: VaultIndexUpdate) => void),
}));

const vectors = vi.hoisted(() => ({
  vectorsBytes: 0 as number | null,
  modelOnDisk: false,
  modelBytes: 0,
  probe: vi.fn(),
  remove: vi.fn(async () => true),
  removeModel: vi.fn(async () => true),
  forget: vi.fn(async () => undefined),
}));

vi.mock('@/entities/vault-session', () => {
  const readVault = () => ({ handle: bridge.rootPath === null ? null : { rootPath: bridge.rootPath } });
  return {
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { rootPath: string }) => handle.rootPath,
}));
vi.mock('@/shared/lib/preferences/vault-index-preference', () => ({ vaultIndexPreference: { fallback: 'on', read: () => bridge.indexSwitch, subscribe: () => () => undefined, use: () => bridge.indexSwitch, write: vi.fn() } }));
vi.mock('@/shared/lib/vault-folder/vault-index/tauri-vault-index', () => ({
  clearVaultIndex: bridge.clear,
  syncVaultIndex: bridge.sync,
  vaultIndexStatus: bridge.status,
  onVaultIndexUpdated: async (listener: (update: VaultIndexUpdate) => void) => {
    bridge.listener = listener;
    return () => undefined;
  },
}));
vi.mock('@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors', () => ({ probeVectors: vectors.probe }));
vi.mock('@/features/vault-vectors', () => ({
  useVectorStatus: () => (vectors.vectorsBytes === null ? null : { vectorsBytes: vectors.vectorsBytes }),
  remove: vectors.remove,
  removeModel: vectors.removeModel,
  forgetChoices: vectors.forget,
}));

const status = (sizeBytes: number, allBytes: number, vaults: number) => ({
  state: 'ready',
  indexed: 1,
  total: 1,
  sizeBytes,
  allBytes,
  vaults,
});

function renderSettings() {
  return render(
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <StoredHereSettings />
    </IntlProvider>,
  );
}

/** The chip ignores a second press that lands inside its double-click guard. */
function confirm(testId: string) {
  fireEvent.click(screen.getByTestId(testId));
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2000);
  fireEvent.click(screen.getByTestId(testId));
  clock.mockRestore();
}

beforeEach(() => {
  bridge.rootPath = '/vaults/atlas';
  bridge.indexSwitch = 'on';
  bridge.clear.mockReset();
  bridge.status.mockReset();
  bridge.sync.mockReset();
  vectors.vectorsBytes = 0;
  vectors.modelOnDisk = false;
  vectors.modelBytes = 0;
  vectors.probe.mockReset();
  vectors.probe.mockImplementation(async () => ({ builtin: { onDisk: vectors.modelOnDisk, modelBytes: vectors.modelBytes, keptBytes: 1_210_000_000 } }));
  vectors.remove.mockClear();
  vectors.removeModel.mockClear();
  vectors.forget.mockClear();
});

describe('StoredHereSettings', () => {
  it("shows the open folder's size and deletes only that folder's index and its search by meaning", async () => {
    bridge.status.mockResolvedValue(status(76 * 1024 * 1024, 200 * 1024 * 1024, 3));
    bridge.clear.mockResolvedValue(status(0, 124 * 1024 * 1024, 2));
    renderSettings();

    const row = screen.getByTestId('app-settings-vault-index-size');
    await waitFor(() => expect(row).toHaveTextContent("76 MB for this folder. Delete removes this folder's index and its search by meaning"));
    confirm('app-settings-vault-index-delete');

    await waitFor(() => expect(bridge.clear).toHaveBeenCalledWith('/vaults/atlas'));
    await waitFor(() => expect(row).toHaveTextContent("Deleted this folder's index and its search by meaning."));
    await waitFor(() => expect(vectors.forget).toHaveBeenCalledWith('/vaults/atlas'));
  });

  it("says so when turning search off leaves an index in place", async () => {
    bridge.status.mockResolvedValue(status(76 * 1024 * 1024, 76 * 1024 * 1024, 1));
    bridge.sync.mockRejectedValue(new Error('left in place'));
    renderSettings();

    const row = screen.getByTestId('app-settings-vault-index-size');
    await waitFor(() => expect(row).toHaveTextContent('76 MB'));
    fireEvent.click(screen.getByRole('radio', { name: 'Off' }));
    await waitFor(() => expect(row).toHaveTextContent('Could not delete the search index. Try again.'));
    expect(vectors.forget).not.toHaveBeenCalled();
  });

  it("names every folder when none is open, because Delete then removes them all", async () => {
    bridge.rootPath = null;
    bridge.status.mockResolvedValue(status(0, 200 * 1024 * 1024, 3));
    renderSettings();

    await waitFor(() =>
      expect(screen.getByTestId('app-settings-vault-index-size')).toHaveTextContent(
        "200 MB for 3 folders. Delete removes every folder's index and search by meaning",
      ),
    );
    expect(screen.queryByTestId('app-settings-vector-size')).toBeNull();
  });

  it("deletes this folder's search by meaning and the model, each from its own row", async () => {
    bridge.status.mockResolvedValue(status(76 * 1024 * 1024, 76 * 1024 * 1024, 1));
    vectors.vectorsBytes = 13_700_000;
    vectors.modelOnDisk = true;
    vectors.modelBytes = 1_210_000_000;
    renderSettings();

    const meaning = screen.getByTestId('app-settings-vector-size');
    expect(meaning).toHaveTextContent('14 MB for this folder. Delete removes it; preparing again reads every file.');
    const model = await screen.findByTestId('app-settings-vector-model');
    expect(model).toHaveTextContent('1.2 GB, bge-m3 by BAAI (MIT).');

    confirm('app-settings-vector-delete');
    await waitFor(() => expect(meaning).toHaveTextContent("Deleted this folder's search by meaning."));
    expect(vectors.remove).toHaveBeenCalledWith('/vaults/atlas');

    vectors.modelOnDisk = false;
    vectors.modelBytes = 0;
    confirm('app-settings-vector-model-delete');
    await waitFor(() => expect(model).toHaveTextContent('Deleted the model.'));
    expect(vectors.removeModel).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('app-settings-vector-model-delete')).toBeNull();
  });

  it('says so when the app refuses to delete search by meaning', async () => {
    bridge.status.mockResolvedValue(status(76 * 1024 * 1024, 76 * 1024 * 1024, 1));
    vectors.vectorsBytes = 13_700_000;
    vectors.remove.mockResolvedValueOnce(false);
    renderSettings();

    confirm('app-settings-vector-delete');
    await waitFor(() =>
      expect(screen.getByTestId('app-settings-vector-size')).toHaveTextContent('Could not delete search by meaning. Try again.'),
    );
  });

  it('says whether a model is stored could not be checked instead of leaving its row out', async () => {
    bridge.status.mockResolvedValue(status(0, 0, 0));
    vectors.probe.mockRejectedValue(new Error('probe refused'));
    renderSettings();
    expect(await screen.findByTestId('app-settings-vector-model')).toHaveTextContent(
      'Could not check whether the model is stored. Open Settings again to retry.',
    );
    expect(screen.queryByTestId('app-settings-vector-model-delete')).toBeNull();
  });

  it('leaves the model row out while the model holds nothing, and the folder row out with the index off', async () => {
    bridge.status.mockResolvedValue(status(76 * 1024 * 1024, 76 * 1024 * 1024, 1));
    const { unmount } = renderSettings();
    expect(screen.getByTestId('app-settings-vector-size')).toHaveTextContent('Nothing stored');
    await waitFor(() => expect(vectors.probe).toHaveBeenCalledWith('/vaults/atlas', null));
    expect(screen.queryByTestId('app-settings-vector-model')).toBeNull();
    unmount();

    bridge.indexSwitch = 'off';
    renderSettings();
    await waitFor(() => expect(vectors.probe).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('app-settings-vector-size')).toBeNull();
    expect(screen.queryByTestId('app-settings-vector-model')).toBeNull();
  });

  it.each([
    ['with the index off', () => { bridge.indexSwitch = 'off'; }],
    ['with no folder open', () => { bridge.rootPath = null; }],
    ['with a folder open', () => undefined],
  ])('shows a download that did not finish, with its size and Delete, %s', async (_when, arrange) => {
    arrange();
    bridge.status.mockResolvedValue(status(0, 0, 0));
    vectors.modelBytes = 915_000_000;
    renderSettings();
    const model = await screen.findByTestId('app-settings-vector-model');
    expect(model).toHaveTextContent('Download not finished · 915 MB');
    expect(vectors.probe).toHaveBeenCalledWith(bridge.rootPath, null);

    vectors.modelBytes = 0;
    confirm('app-settings-vector-model-delete');
    await waitFor(() => expect(model).toHaveTextContent('Deleted the model.'));
    expect(vectors.removeModel).toHaveBeenCalledTimes(1);
  });
});

describe('a size that has not been read', () => {
  const empty = en.settingsPrivacy.storedHere.empty;
  const row = () => screen.getByTestId('app-settings-vault-index-size');

  it('is not said to be nothing stored while it is being read', async () => {
    bridge.status.mockImplementation(() => new Promise(() => {}));
    renderSettings();
    expect(row()).not.toHaveTextContent(empty);
    await waitFor(() => expect(bridge.status).toHaveBeenCalled());
    expect(row()).not.toHaveTextContent(empty);
  });

  it('is said to be unknown when the read fails, and the index can still be deleted', async () => {
    bridge.status.mockRejectedValue(new Error('denied'));
    bridge.clear.mockResolvedValue(null);
    renderSettings();
    expect(await screen.findByTestId('app-settings-vault-index-delete')).toBeInTheDocument();
    expect(row()).not.toHaveTextContent(empty);
    confirm('app-settings-vault-index-delete');
    await waitFor(() => expect(bridge.clear).toHaveBeenCalledWith('/vaults/atlas'));
  });

  it('is not said to be nothing stored for search by meaning before its status arrives', async () => {
    bridge.status.mockResolvedValue(status(0, 0, 0));
    vectors.vectorsBytes = null;
    renderSettings();
    expect(await screen.findByTestId('app-settings-vector-size')).toHaveTextContent(en.settingsPrivacy.storedHere.sizeNotYet);
  });

  it('is said to be nothing stored once the read answers with zero', async () => {
    bridge.status.mockResolvedValue(status(0, 0, 0));
    renderSettings();
    await waitFor(() => expect(row()).toHaveTextContent(empty));
    expect(screen.queryByTestId('app-settings-vault-index-delete')).toBeNull();
  });
});

describe('the index size while a build runs', () => {
  afterEach(() => vi.useRealTimers());

  it('reads the status once and grows with each update the build sends, asking nothing in between', async () => {
    vi.useFakeTimers();
    bridge.status.mockResolvedValue({ ...status(0, 0, 0), state: 'building', indexed: 10, total: 900 });
    renderSettings();
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(bridge.status).toHaveBeenCalledTimes(1);

    act(() => bridge.listener?.({ rootPath: '/vaults/atlas', status: { ...status(3 * 1024 * 1024, 3 * 1024 * 1024, 1), state: 'building', indexed: 400, total: 900 }, changed: true }));
    expect(screen.getByTestId('app-settings-vault-index-size')).toHaveTextContent('3 MB for this folder');
    expect(bridge.status).toHaveBeenCalledTimes(1);
  });
});
