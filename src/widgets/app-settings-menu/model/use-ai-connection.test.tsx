import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { describe, expect, it, vi } from 'vitest';
import { useAiConnection } from './use-ai-connection';

vi.mock('@/shared/lib/llm-connection/tauri-secrets', () => ({ SECRET_PROVIDERS: [] }));
vi.mock('@/shared/lib/llm-connection/tauri-jev', () => ({ jevSecretStatus: vi.fn() }));
const audit = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-audit-source', () => ({ openTauriAuditSource: audit.open }));

/** The app's audit source for one folder, streaming `stream`. */
const opened = (stream: ReadableStream<Uint8Array>) => ({ missing: false, stream, finish: async () => {}, cancel: async () => {} });
const lines = (text: string) => new ReadableStream<Uint8Array>({ start(controller) {
  controller.enqueue(new TextEncoder().encode(text));
  controller.close();
} });

describe('audit loading lifecycle', () => {
  it('reads a different same-name folder and exposes failure without inventing zero', async () => {
    const folder = (provider: string, fail = false) => ({ name: 'same', rootPath: `/${provider}/same`, provider, fail }) as unknown as FileSystemDirectoryHandle;
    audit.open.mockImplementation(async ({ provider, fail }: { provider: string; fail: boolean }) => opened(fail
      ? new ReadableStream<Uint8Array>({ pull(controller) { controller.error(new Error('read denied')); } })
      : lines(JSON.stringify({ v: 1, at: 'now', provider }))));
    const { result, rerender } = renderHook(({ vaultHandle }) => useAiConnection({ vaultHandle }), { initialProps: { vaultHandle: folder('first') } });
    await waitFor(() => expect(result.current.auditEntries[0]?.provider).toBe('first'));
    rerender({ vaultHandle: folder('second') });
    await waitFor(() => expect(result.current.auditEntries[0]?.provider).toBe('second'));
    const failing = folder('third', true);
    rerender({ vaultHandle: failing });
    await waitFor(() => expect(result.current.auditError).toBe('failed'));
    expect(result.current.auditTotal).toBeNull(); expect(result.current.auditEntries).toEqual([]);
    rerender({ vaultHandle: folder('recovered') });
    await waitFor(() => expect(result.current.auditEntries[0]?.provider).toBe('recovered'));
    expect(result.current.auditError).toBeNull();
  });
  it('releases a superseded reader and shows only the completed current count', async () => {
    const cancel = vi.fn();
    audit.open.mockReset()
      .mockResolvedValueOnce(opened(new ReadableStream<Uint8Array>({ cancel })))
      .mockResolvedValueOnce(opened(lines('{"v":1,"at":"now","provider":"local"}\n')));
    const vaultHandle = { name: 'vault', rootPath: '/vault' } as unknown as FileSystemDirectoryHandle;
    const { result, rerender } = renderHook(({ vaultHandle }) => useAiConnection({ vaultHandle }), { initialProps: { vaultHandle: vaultHandle as FileSystemDirectoryHandle | null } });
    expect(result.current.auditTotal).toBeNull();
    await waitFor(() => expect(audit.open).toHaveBeenCalledTimes(1));
    act(() => result.current.refreshAudit());
    await waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.auditTotal).toBe(1));
    expect(result.current.auditEntries.map(entry => entry.provider)).toEqual(['local']);
    rerender({ vaultHandle: null });
    await waitFor(() => expect(result.current.auditTotal).toBe(0));
    expect(result.current.auditEntries).toEqual([]);
  });
});
