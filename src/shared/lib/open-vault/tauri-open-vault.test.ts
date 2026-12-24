import { afterEach, describe, expect, it, vi } from 'vitest';

import { installInvoke as installInvokeCalls, resetTauriApiMock } from '../../../../tests/helpers/tauri-invoke-calls';
import cases from '../../../../tests/fixtures/map-wire-cases.json';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
  Channel: class {
    onmessage: (message: unknown) => void;
    constructor(onmessage: (message: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));

import { failureCodeOf } from '@/shared/lib/failures/failure-code';

import { decodeFlatLayoutReply } from './flat-layout-wire';
import {
  filterOpenVaultNames,
  findSimilarOpenVaultTitle,
  isKeptAt,
  rankOpenVaultProjects,
  requestOpenVaultLayout,
  resyncOpenVault,
  startOpenVault,
  startOpenVaultOfFiles,
} from './tauri-open-vault';
import { vaultIndexPreference } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';

const installInvoke = (handler: Parameters<typeof installInvokeCalls>[1]) => installInvokeCalls(tauriApiMock, handler);

afterEach(() => resetTauriApiMock(tauriApiMock));

const bytesOf = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

describe('requestOpenVaultLayout', () => {
  const [placed] = cases.requests.filter((entry) => entry.request.view === 'flat' && entry.ids.length > 0);

  it('sends the request bytes as the raw body and resolves with the reply bytes', async () => {
    const body = bytesOf(placed.hex);
    const calls = installInvoke(() => bytesOf(placed.reply.hex).buffer);

    const reply = await requestOpenVaultLayout(body);

    expect(calls).toEqual([{ command: 'open_vault_layout', args: body }]);
    expect(reply).toBeInstanceOf(Uint8Array);
    expect(decodeFlatLayoutReply(reply, placed.ids).positions.size).toBeGreaterThan(0);
  });

  it('rejects with the code Rust refused with', async () => {
    installInvoke(() => {
      throw 'cancelled';
    });

    const refusal = await requestOpenVaultLayout(bytesOf(placed.hex)).catch((error: unknown) => error);

    expect(failureCodeOf(refusal)).toBe('cancelled');
  });

  it('rejects with no-runtime outside the app and sends nothing', async () => {
    const refusal = await requestOpenVaultLayout(bytesOf(placed.hex)).catch((error: unknown) => error);

    expect(failureCodeOf(refusal)).toBe('no-runtime');
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });
});

const stamp = { openId: 2, revision: 3, request: 4 };

/** The reply `encode_name_filter_reply` writes: stamp, count, then one bit per entry. */
function nameFilterBytes(count: number, kept: number[]): ArrayBuffer {
  const bytes = new Uint8Array(16 + Math.ceil(count / 8));
  const view = new DataView(bytes.buffer);
  [stamp.openId, stamp.revision, stamp.request, count].forEach((word, at) => view.setUint32(at * 4, word, true));
  for (const position of kept) bytes[16 + (position >> 3)]! |= 1 << (position & 7);
  return bytes.buffer;
}

describe('filterOpenVaultNames', () => {
  it('reads one flag per entry from the reply bytes', async () => {
    const request = { stamp, list: 'documents' as const, query: 'order' };
    const calls = installInvoke(() => nameFilterBytes(10, [0, 8, 9]));

    const reply = await filterOpenVaultNames(request);

    expect(calls).toEqual([{ command: 'open_vault_name_filter', args: { request } }]);
    expect(reply.stamp).toEqual(stamp);
    expect(Array.from({ length: 11 }, (_, position) => isKeptAt(reply, position))).toEqual([
      true, false, false, false, false, false, false, false, true, true, false,
    ]);
  });

  it('refuses a reply whose length does not match its count', async () => {
    installInvoke(() => nameFilterBytes(10, []).slice(0, 17));

    const refusal = await filterOpenVaultNames({ stamp, list: 'concepts', query: 'x' }).catch((error: unknown) => error);

    expect(failureCodeOf(refusal)).toBe('search-failed');
  });
});

describe('rankOpenVaultProjects', () => {
  it('asks by query alone: the projects stay in the snapshot Rust holds', async () => {
    const request = { stamp, query: '원장', isHub: true, limit: 20 };
    const calls = installInvoke(() => ({ stamp, rows: [], total: 0 }));

    await rankOpenVaultProjects(request);

    expect(calls).toEqual([{ command: 'open_vault_rank_projects', args: { request } }]);
  });
});

describe('outside the app', () => {
  it('rejects every search with no-runtime and sends nothing', async () => {
    const refusals = await Promise.all([
      filterOpenVaultNames({ stamp, list: 'concepts', query: 'x' }).catch((error: unknown) => error),
      findSimilarOpenVaultTitle({ stamp, list: 'concepts', title: 'x', kind: 'domain' }).catch((error: unknown) => error),
      rankOpenVaultProjects({ stamp, query: 'x', limit: 20 }).catch((error: unknown) => error),
    ]);

    expect(refusals.map(failureCodeOf)).toEqual(['no-runtime', 'no-runtime', 'no-runtime']);
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });
});

describe('startOpenVault', () => {
  it('names the pick that led to the folder', async () => {
    const calls = installInvoke(() => ({ openId: 3, revision: 1 }));
    await startOpenVault('/shop/atlas', () => undefined, '/shop');
    expect(calls[0]).toMatchObject({ args: { rootPath: '/shop/atlas', picked: '/shop' } });
  });

  it('names the folder and hands Rust the channel its messages arrive on', async () => {
    const calls = installInvoke(() => ({ openId: 3, revision: 1 }));
    const received: unknown[] = [];

    const identity = await startOpenVault('/vault', (message) => received.push(message));
    const { messages } = calls[0]!.args as { messages: { onmessage: (message: unknown) => void } };
    messages.onmessage({ type: 'ready' });

    expect(identity).toEqual({ openId: 3, revision: 1 });
    expect(calls[0]).toMatchObject({ command: 'open_vault_start', args: { rootPath: '/vault' } });
    expect(received).toEqual([{ type: 'ready' }]);
  });

  it('tells Rust each row part was taken, after the page handled it, and nothing else', async () => {
    const calls = installInvoke(() => ({ openId: 3, revision: 1 }));
    const handled: string[] = [];

    await startOpenVault('/vault', (message) => {
      handled.push(message.type);
      if (message.type === 'changed') throw new Error('page failed');
    });
    const { messages } = calls[0]!.args as { messages: { onmessage: (message: unknown) => void } };
    for (const type of ['progress', 'rows', 'ready', 'changed']) {
      try {
        messages.onmessage({ openId: 3, revision: 1, type });
      } catch {
        // The page's own failure still reaches the channel; the part still counts as taken.
      }
    }

    expect(handled).toEqual(['progress', 'rows', 'ready', 'changed']);
    expect(calls.slice(1)).toEqual([
      { command: 'open_vault_part_taken', args: { openId: 3 } },
      { command: 'open_vault_part_taken', args: { openId: 3 } },
    ]);
  });

  it('asks Rust to keep the rows only while the derived index is on', async () => {
    const calls = installInvoke(() => ({ openId: 1, revision: 1 }));
    const read = vi.spyOn(vaultIndexPreference, 'read').mockReturnValueOnce('on').mockReturnValueOnce('off');
    await startOpenVault('/vault', () => undefined);
    await startOpenVault('/vault', () => undefined);
    read.mockRestore();

    expect(calls.map((call) => (call.args as { keepRows: boolean }).keepRows)).toEqual([true, false]);
  });

  it('opens sent files in place of a folder, with no path and no rows kept', async () => {
    const calls = installInvoke(() => ({ openId: 4, revision: 1 }));
    const files = [{ relativePath: 'a.md', mtimeMs: 1, bytes: 'YQ==' }];

    await startOpenVaultOfFiles(files, () => undefined);

    expect(calls[0]).toMatchObject({ command: 'open_vault_start', args: { files } });
    expect(calls[0]!.args).not.toHaveProperty('rootPath');
    expect(calls[0]!.args).not.toHaveProperty('keepRows');
  });

  it('refuses outside the app and asks nothing', async () => {
    const refusals = await Promise.all([
      startOpenVault('/vault', () => undefined).catch((error: unknown) => error),
      startOpenVaultOfFiles([], () => undefined).catch((error: unknown) => error),
      resyncOpenVault(1).catch((error: unknown) => error),
    ]);

    expect(refusals.map(failureCodeOf)).toEqual(['no-runtime', 'no-runtime', 'no-runtime']);
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });
});
