import { afterEach, describe, expect, it, vi } from 'vitest';

import { installInvoke, resetTauriApiMock } from '../../../../tests/helpers/tauri-invoke-calls';
import type { TaskBaselineReply } from './task-baseline-protocol';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import { captureTaskBaseline } from './tauri-task-baseline';

afterEach(() => resetTauriApiMock(tauriApiMock));

const source = {
  rootPath: '/source', sourceId: 'source-id', kind: 'git' as const, revision: 'abc123',
  fingerprint: 'tree-fingerprint', dirty: true, truncated: false, files: ['src/a.ts'],
};
const digest = 'sha256:6db7d803e74f1ffa7d8f5adc0bf95b3e15bf4c8373fffadf546227cc6c6742cb';
const complete: TaskBaselineReply = {
  status: 'complete', slugs: ['capabilities/refund'], bytes: 6, meaningBasis: 'meaning:sha256:basis',
  documents: [{ slug: 'capabilities/refund', raw: 'before', mtime: 10, contentDigest: digest }],
};
const documents = [{ slug: 'capabilities/refund', path: 'capabilities/refund.md' }];

function answering(reply: TaskBaselineReply | (() => TaskBaselineReply)) {
  return installInvoke(tauriApiMock, ({ command }) => {
    if (command === 'acp_task_baseline_capture') return typeof reply === 'function' ? reply() : reply;
    throw new Error(`unexpected command: ${command}`);
  });
}

describe('captureTaskBaseline', () => {
  it('asks the app for the notes once and keeps its documents with a tagged source basis', async () => {
    const calls = answering(complete);
    const result = await captureTaskBaseline({
      vaultId: '/vault', rootPath: '/vault', documents, isCurrent: () => true,
      inspectSource: async () => source, now: () => '2026-09-14T00:00:00.000Z',
    });
    expect(calls).toEqual([{ command: 'acp_task_baseline_capture', args: { rootPath: '/vault', documents } }]);
    expect(result).toMatchObject({
      status: 'available', capturedAt: '2026-09-14T00:00:00.000Z', vaultId: '/vault',
      scope: { requestedSlugs: ['capabilities/refund'], capturedSlugs: ['capabilities/refund'] },
      counts: { requested: 1, captured: 1, bytes: 6 }, sourceUnavailableReasons: [],
      documents: [{ slug: 'capabilities/refund', raw: 'before', mtime: 10, contentDigest: digest }],
      meaningBasis: 'meaning:sha256:basis',
      sourceBasis: { kind: 'git', revision: 'abc123', fingerprint: 'tree-fingerprint', sourceId: 'source-id' },
    });
    if (result.status !== 'available') throw new Error('expected available baseline');
    expect(result.sourceBasis?.sourceBasisId).toMatch(/^source:sha256:[a-f0-9]{64}$/);
    expect(Object.isFrozen(result.documents[0])).toBe(true);
  });

  it('passes the app refusal on with its progress', async () => {
    answering({ status: 'failed', slugs: ['a', 'b'], reason: 'document_too_large', captured: 1, bytes: 5 });
    await expect(captureTaskBaseline({ vaultId: '/vault', rootPath: '/vault', documents, isCurrent: () => true }))
      .resolves.toMatchObject({
        status: 'unavailable', reasons: ['document_too_large'], documents: [], meaningBasis: null,
        scope: { requestedSlugs: ['a', 'b'], capturedSlugs: ['a'] }, counts: { requested: 2, captured: 1, bytes: 5 },
      });
  });

  it('refuses an empty or oversized scope without asking the app or inspecting the source', async () => {
    const calls = answering(complete);
    const inspectSource = vi.fn(async () => source);
    await expect(captureTaskBaseline({ vaultId: '/vault', rootPath: '/vault', documents: [], isCurrent: () => true, inspectSource }))
      .resolves.toMatchObject({ status: 'unavailable', reasons: ['empty_scope'] });
    const many = Array.from({ length: 1_001 }, (_, at) => ({ slug: `n${at}`, path: `n${at}.md` }));
    await expect(captureTaskBaseline({ vaultId: '/vault', rootPath: '/vault', documents: many, isCurrent: () => true, inspectSource }))
      .resolves.toMatchObject({ status: 'unavailable', reasons: ['scope_too_large'] });
    expect(calls).toEqual([]);
    expect(inspectSource).not.toHaveBeenCalled();
  });

  it('drops an answer whose context changed while the app read the notes', async () => {
    let current = true;
    answering(() => { current = false; return complete; });
    await expect(captureTaskBaseline({ vaultId: '/vault', rootPath: '/vault', documents, isCurrent: () => current }))
      .resolves.toMatchObject({ status: 'unavailable', reasons: ['context_changed'] });

    current = true;
    const calls = answering(complete);
    await expect(captureTaskBaseline({
      vaultId: '/vault', rootPath: '/vault', documents, isCurrent: () => current,
      inspectSource: async () => { current = false; return null; },
    })).resolves.toMatchObject({ status: 'unavailable', reasons: ['context_changed'] });
    expect(calls).toEqual([]);
  });

  it('keeps complete meaning bytes while a missing or drifting source stays explicit and null', async () => {
    answering(complete);
    await expect(captureTaskBaseline({ vaultId: '/vault', rootPath: '/vault', documents, isCurrent: () => true }))
      .resolves.toMatchObject({ status: 'available', sourceBasis: null, sourceUnavailableReasons: ['missing'] });

    let calls = 0;
    await expect(captureTaskBaseline({
      vaultId: '/vault', rootPath: '/vault', documents, isCurrent: () => true,
      inspectSource: async () => ({ ...source, fingerprint: calls++ ? 'after' : 'before' }),
    })).resolves.toMatchObject({ status: 'available', sourceBasis: null, sourceUnavailableReasons: ['changed_during_capture'] });

    await expect(captureTaskBaseline({
      vaultId: '/vault', rootPath: '/vault', documents, isCurrent: () => true,
      inspectSource: async () => { throw new Error('denied'); },
    })).resolves.toMatchObject({ status: 'available', sourceBasis: null, sourceUnavailableReasons: ['read_failed'] });
  });

  it('fails outside the installed app, which the turn records as a failed capture', async () => {
    await expect(captureTaskBaseline({ vaultId: '/vault', rootPath: '/vault', documents, isCurrent: () => true }))
      .rejects.toThrow('installed app');
  });
});
