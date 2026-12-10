import { afterEach, describe, expect, it, vi } from 'vitest';

import { installInvoke as installInvokeCalls, resetTauriApiMock } from '../../../../tests/helpers/tauri-invoke-calls';
import cases from '../../../../tests/fixtures/flat-layout-wire-cases.json';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import { failureCodeOf } from '@/shared/lib/failures/failure-code';

import { decodeFlatLayoutReply } from './flat-layout-wire';
import { requestOpenVaultLayout } from './tauri-open-vault';

const installInvoke = (handler: Parameters<typeof installInvokeCalls>[1]) => installInvokeCalls(tauriApiMock, handler);

afterEach(() => resetTauriApiMock(tauriApiMock));

const bytesOf = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

describe('requestOpenVaultLayout', () => {
  const [placed] = cases.requests.filter((entry) => entry.ids.length > 0);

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
