import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { FailureClass } from '@/shared/contract/failure';

const app = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@tauri-apps/api/core', () => ({ invoke: app.invoke, isTauri: () => true }));

import { readAgentActivityLog } from './vault-sidecars';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTauriVaultRootPath: vi.fn(() => '/Users/dana/vault'),
}));

const read = () => readAgentActivityLog({} as FileSystemDirectoryHandle);
const refused = (code: string, of: FailureClass) => ({ code, class: of, retry: { kind: 'never' } });

beforeEach(() => {
  app.invoke.mockReset();
});

describe('an activity log that was not read', () => {
  it.each([
    refused('vault-record-unreadable', 'outside'),
    refused('vault-root-not-granted', 'not-allowed'),
    refused('deadline-passed', 'not-now'),
  ])('is unreadable and never "nothing on record": $code', async (failure) => {
    app.invoke.mockRejectedValue(failure);
    expect(await read()).toMatchObject({ kind: 'unreadable' });
    // Its code is in the app log already, written by Rust.
    expect(app.invoke).toHaveBeenCalledTimes(1);
  });

  it('is absent in a folder that is gone, and nothing is asked without a folder of the app', async () => {
    app.invoke.mockRejectedValue(refused('vault-missing', 'outside'));
    expect(await read()).toEqual({ kind: 'absent' });
    vi.mocked(getTauriVaultRootPath).mockReturnValueOnce(undefined);
    expect(await read()).toEqual({ kind: 'absent' });
    expect(app.invoke).toHaveBeenCalledTimes(1);
  });
});
