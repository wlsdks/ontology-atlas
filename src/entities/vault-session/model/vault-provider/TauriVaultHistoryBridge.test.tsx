import { render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), look: vi.fn(), root: '/vault' as string | null }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@/shared/lib/open-vault/git-look', () => ({ lookAtGitAgain: mocks.look }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({ getTauriVaultRootPath: () => mocks.root }));
vi.mock('./local-vault-context', () => ({ useLocalVaultState: () => ({ status: 'loaded', handle: {} }) }));

import { TauriVaultHistoryBridge } from './TauriVaultHistoryBridge';

let stamp: string | null;
const rounds = (count: number) => vi.advanceTimersByTimeAsync(count * 1_500);

beforeEach(() => {
  vi.useFakeTimers();
  stamp = 'a';
  mocks.root = '/vault';
  mocks.invoke.mockReset().mockImplementation(async () => {
    if (stamp === null) throw new Error('unread');
    return stamp;
  });
  mocks.look.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('looks at Git once for a commit, and once for a rebase after its last step', async () => {
  const { unmount } = render(<TauriVaultHistoryBridge />);
  await rounds(3);
  expect(mocks.look, 'the first answer is where it starts').not.toHaveBeenCalled();
  stamp = 'b';
  await rounds(2);
  expect(mocks.look).toHaveBeenCalledTimes(1);
  for (const step of ['c', 'd', 'e']) {
    stamp = step;
    await rounds(1);
  }
  expect(mocks.look).toHaveBeenCalledTimes(1);
  await rounds(3);
  expect(mocks.look).toHaveBeenCalledTimes(2);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('takes an answer it could not read for no news, and asks nothing while the window is hidden', async () => {
  render(<TauriVaultHistoryBridge />);
  await rounds(1);
  stamp = null;
  await rounds(3);
  stamp = 'a';
  await rounds(3);
  expect(mocks.look).not.toHaveBeenCalled();

  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  mocks.invoke.mockClear();
  await rounds(3);
  expect(mocks.invoke).not.toHaveBeenCalled();
});

it('asks nothing of a folder with no path on disk', async () => {
  mocks.root = null;
  render(<TauriVaultHistoryBridge />);
  await rounds(3);
  expect(mocks.invoke).not.toHaveBeenCalled();
});
