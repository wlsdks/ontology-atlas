import { beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ invoke: vi.fn(async () => undefined), tail: vi.fn<(root: string) => Promise<string>>() }));

vi.mock('@tauri-apps/api/core', () => ({ invoke: app.invoke, isTauri: () => true }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({ readTauriVaultTextTail: app.tail }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTauriVaultRootPath: (handle: { rootPath: string }) => handle.rootPath,
}));

const folder = (rootPath: string) => ({ rootPath }) as unknown as FileSystemDirectoryHandle;
const DENIED = 'Operation not permitted (os error 1)';

async function reader() {
  vi.resetModules();
  const { readAgentActivityLog } = await import('./vault-sidecars');
  return async (rootPath = '/Users/dana/vault') => (await readAgentActivityLog(folder(rootPath))).kind;
}

const reported = () => app.invoke.mock.calls.length;

beforeEach(() => {
  app.invoke.mockClear();
  app.tail.mockReset();
});

describe('what the app log hears of an unreadable activity log', () => {
  it('is told once of a failure that lasts, poll after poll', async () => {
    const read = await reader();
    app.tail.mockRejectedValue(DENIED);
    for (let poll = 0; poll < 30; poll += 1) expect(await read()).toBe('unreadable');
    expect(reported()).toBe(1);
  });

  it('is told again when the log fails for another reason, or after it was readable or gone', async () => {
    const read = await reader();
    app.tail.mockRejectedValue(DENIED);
    await read();
    app.tail.mockRejectedValue('Input/output error (os error 5)');
    await read();
    expect(reported()).toBe(2);
    app.tail.mockResolvedValueOnce('');
    await read();
    await read();
    expect(reported()).toBe(3);
    app.tail.mockRejectedValueOnce('No such file or directory (os error 2)');
    await read();
    await read();
    expect(reported()).toBe(4);
  });

  it('keeps two folders apart', async () => {
    const read = await reader();
    app.tail.mockRejectedValue(DENIED);
    await read('/one');
    await read('/two');
    await read('/one');
    expect(reported()).toBe(2);
  });
});

describe('a folder no agent has written to, on Windows', () => {
  it('has no log, which is not a log that could not be read', async () => {
    vi.stubGlobal('navigator', { platform: 'Win32' });
    const read = await reader();
    app.tail.mockRejectedValue('The system cannot find the path specified. (os error 3)');
    expect(await read()).toBe('absent');
    expect(reported()).toBe(0);
    vi.unstubAllGlobals();
  });
});
