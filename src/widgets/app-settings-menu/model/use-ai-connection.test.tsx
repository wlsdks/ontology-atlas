import { act, renderHook } from '@testing-library/react';
import { type AnswerOf, invokeOf } from '@/tests/helpers/fake-operations';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SentLog } from '@/shared/contract/vault';
import { useAiConnection } from './use-ai-connection';

vi.mock('@/shared/lib/llm-connection/tauri-secrets', () => ({ SECRET_PROVIDERS: [] }));
vi.mock('@/shared/lib/llm-connection/tauri-jev', () => ({ jevSecretStatus: vi.fn() }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTauriVaultRootPath: (handle: { rootPath?: string }) => handle.rootPath,
}));
const app = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: app.invoke, isTauri: () => true }));

const logTo = (to: string): SentLog => ({
  rows: [{ sentAt: '2026-12-24T07:00:00.000Z', to, purpose: 'ask', what: { kind: 'vault', chars: 1 }, ended: 'ok' }],
  total: 1, newer: 0, damaged: 0,
});
const folder = (rootPath?: string) => ({ name: 'same', rootPath }) as unknown as FileSystemDirectoryHandle;
const refusedWith = (code: Extract<AnswerOf<'vault_sent_log'>, { refused: unknown }>['refused']['code']): AnswerOf<'vault_sent_log'> => ({ refused: { code, class: 'outside', retry: { kind: 'ask' } } });
const shown = (vaultHandle: FileSystemDirectoryHandle | null) =>
  renderHook((props) => useAiConnection(props), { initialProps: { vaultHandle } });

beforeEach(() => {
  app.invoke.mockReset();
});

describe('audit loading lifecycle', () => {
  it('reads a different same-name folder and exposes failure without inventing zero', async () => {
    app.invoke.mockImplementation(invokeOf({ vault_sent_log: ({ vaultPath }) => (vaultPath === '/third' ? refusedWith('sent-log-unreadable') : logTo(vaultPath)) }));
    const { result, rerender } = shown(folder('/first'));
    await waitFor(() => expect(result.current.auditLog?.rows[0]?.to).toBe('/first'));
    expect(app.invoke).toHaveBeenCalledWith('vault_sent_log', { vaultPath: '/first' });
    rerender({ vaultHandle: folder('/second') });
    await waitFor(() => expect(result.current.auditLog?.rows[0]?.to).toBe('/second'));
    rerender({ vaultHandle: folder('/third') });
    await waitFor(() => expect(result.current.auditError).toBe('failed'));
    expect(result.current.auditLog).toBeNull();
    rerender({ vaultHandle: folder('/recovered') });
    await waitFor(() => expect(result.current.auditLog?.rows[0]?.to).toBe('/recovered'));
    expect(result.current.auditError).toBeNull();
  });

  it.each([
    ['sent-log-changed', 'changed'],
    ['deadline-passed', 'expired'],
    ['sent-log-unreadable', 'failed'],
    ['vault-missing', 'failed'],
    ['vault-root-not-granted', 'failed'],
  ] as const)('tells %s as %s', async (code, told) => {
    app.invoke.mockImplementation(invokeOf({ vault_sent_log: () => refusedWith(code) }));
    const { result } = shown(folder('/vault'));
    await waitFor(() => expect(result.current.auditError).toBe(told));
    expect(result.current.auditLog).toBeNull();
  });

  it('shows the answer of the latest ask, whichever comes last', async () => {
    const answers: ((log: SentLog) => void)[] = [];
    app.invoke.mockImplementation(invokeOf({ vault_sent_log: () => new Promise((answer) => { answers.push(answer); }) }));
    const { result, rerender } = shown(folder('/vault'));
    expect(result.current.auditLog).toBeNull();
    act(() => result.current.refreshAudit());
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => { answers[1]!(logTo('new')); answers[0]!(logTo('old')); });
    expect(result.current.auditLog?.rows.map((row) => row.to)).toEqual(['new']);
    rerender({ vaultHandle: null });
    await waitFor(() => expect(result.current.auditLog?.total).toBe(0));
  });

  it('asks nothing of a folder the app does not hold', async () => {
    const { result } = shown(folder());
    await waitFor(() => expect(result.current.auditLog?.total).toBe(0));
    expect(app.invoke).not.toHaveBeenCalled();
  });
});
