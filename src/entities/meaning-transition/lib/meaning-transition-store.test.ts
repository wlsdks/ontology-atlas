import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeaningTransitionV2Input } from '@/shared/lib/meaning-transition/meaning-transition-protocol';
import { prepareMeaningTransition, verifyMeaningTransition } from '@/shared/lib/meaning-transition/tauri-meaning-transition';

const native = vi.hoisted(() => ({
  append: vi.fn(), observe: vi.fn(), readArtifact: vi.fn(), readRecord: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', async () => {
  const { invokeMeaningTransitionThroughRust } = await import('@/tests/helpers/meaning-transition-through-rust');
  return { invoke: invokeMeaningTransitionThroughRust, isTauri: () => true };
});
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({ getTauriVaultRootPath: (value: { root?: string }) => value.root ?? '/vault' }));
vi.mock('@/shared/lib/meaning-transition/tauri-meaning-transition-archive', () => ({
  canArchiveMeaningTransitions: () => true,
  observeMeaningTransitionRoot: native.observe,
  appendTauriMeaningTransitionBundle: native.append,
  readTauriMeaningTransitionArtifact: native.readArtifact,
  readTauriMeaningTransitionRecord: native.readRecord,
}));

import { appendMeaningTransitionV2, meaningTransitionArtifactRef } from './meaning-transition-store';

const A = `sha256:${'a'.repeat(64)}` as const;
const identity = { vaultId: '/vault', sessionGeneration: 1, userEventId: 'event', requestId: 1, toolCallId: 'tool' };
const doc = { path: 'capabilities/refund.md', contentDigest: A, sourceRevision: 'source', meaningRevision: 'meaning', graphRevision: null };
const handle = {} as FileSystemDirectoryHandle;

async function digest(content: string): Promise<`sha256:${string}`> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content)));
  return `sha256:${[...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

async function v2Fixture() {
  const bytes = ['retained before', 'canonical preview'];
  const artifacts = await Promise.all(bytes.map(async (content) => ({ digest: await digest(content), content })));
  const refs = artifacts.map((item) => ({ ref: meaningTransitionArtifactRef(item.digest), contentDigest: item.digest }));
  const base: MeaningTransitionV2Input = {
    eventId: '95f4ba81-41f7-483b-a617-2a4be815be32', createdAt: '2026-09-14T08:00:01.000Z', decisionId: '819f2753-2f91-4e2a-8638-b69051965d3b', phase: 'decision', previous: null,
    identity, task: { label: 'Review refund meaning', digest: A },
    proposal: { digest: A, operation: 'patch_concept', rows: [{ rowId: 'row', operation: 'patch', target: doc.path, rawGuardDigest: artifacts[0]!.digest, expectedPersistedDigest: artifacts[1]!.digest }], artifacts: { retainedBefore: refs[0]!, preview: refs[1]! } },
    meaningDecision: { decisionId: '819f2753-2f91-4e2a-8638-b69051965d3b', action: 'accept_meaning', actionAt: '2026-09-14T08:00:00.000Z', actor: 'user_action', authentication: 'unverified', rationale: null, acceptedGaps: [] },
    reviewEvidence: { status: 'unavailable', reason: 'Prototype fixture has no retained review basis.' },
    acpCorrelation: { status: 'observed', sessionId: 'session', requestId: 1, toolCallId: 'tool', evidence: 'structured_mcp_approval', executionPermission: 'pending' },
    git: { source: { status: 'unavailable', reason: 'source unavailable' }, vault: { status: 'unavailable', reason: 'vault git unavailable' } },
    rowEvidence: [{ rowId: 'row', execution: 'not_run', readback: 'unknown', persistedDigest: null, error: null }], receipts: { codeChecks: 'unknown', merge: 'unknown', deployment: 'unknown' }, remainingQuestions: [],
  };
  const sealed = await prepareMeaningTransition(base);
  const decision = sealed.record.proposal.artifacts.decision;
  artifacts.push({ digest: decision.contentDigest, content: sealed.decisionArtifact });
  base.proposal.artifacts.decision = decision;
  return { base, artifacts };
}

beforeEach(() => {
  vi.clearAllMocks();
  native.observe.mockResolvedValue({ canonicalPath: '/vault', device: 1, inode: 2 });
});

describe('meaning transition v2 linked archive', () => {
  it('archives the immediate decision then requires its exact immutable bytes for terminal append', async () => {
    const { base, artifacts } = await v2Fixture();
    const records = new Map<string, string>(); const retained = new Map(artifacts.map((item) => [item.digest, item.content]));
    native.append.mockImplementation(async (input) => {
      records.set(input.recordFileName, input.recordContent);
      return { recordFileName: input.recordFileName, recordCreated: true, artifacts: input.artifacts.map((item: { digest: string }) => ({ digest: item.digest, fileName: `${item.digest.slice(7)}.artifact`, created: true })) };
    });
    native.readRecord.mockImplementation(async (_root, _identity, name) => records.get(name));
    native.readArtifact.mockImplementation(async (_root, _identity, value) => retained.get(value));
    const decision = (await prepareMeaningTransition(base)).record;
    await expect(appendMeaningTransitionV2({ capturedHandle: handle, record: decision, artifacts, writable: true, isCurrent: () => true })).resolves.toMatchObject({ status: 'archived' });
    const terminal = (await prepareMeaningTransition({ ...base,
      eventId: '05c117c2-17bb-475f-9990-758cf541aa84', createdAt: '2026-09-14T08:01:00.000Z', phase: 'terminal',
      previous: { eventId: decision.eventId, createdAt: decision.createdAt, recordDigest: decision.recordDigest },
      acpCorrelation: { ...base.acpCorrelation, executionPermission: 'rejected' } as MeaningTransitionV2Input['acpCorrelation'],
    })).record;
    const archived = await appendMeaningTransitionV2({ capturedHandle: handle, record: terminal, artifacts, writable: true, isCurrent: () => true });
    expect(archived).toMatchObject({ status: 'archived' });
    expect(terminal.meaningDecision.action).toBe('accept_meaning');
    expect(terminal.rowEvidence[0].execution).toBe('not_run');
  });

  it('rejects a missing or changed previous decision instead of publishing a terminal snapshot', async () => {
    const { base, artifacts } = await v2Fixture();
    const decision = (await prepareMeaningTransition(base)).record;
    const terminal = (await prepareMeaningTransition({ ...base,
      eventId: '05c117c2-17bb-475f-9990-758cf541aa84', createdAt: '2026-09-14T08:01:00.000Z', phase: 'terminal',
      previous: { eventId: decision.eventId, createdAt: decision.createdAt, recordDigest: decision.recordDigest },
      acpCorrelation: { ...base.acpCorrelation, executionPermission: 'allowed' } as MeaningTransitionV2Input['acpCorrelation'],
    })).record;
    native.readRecord.mockRejectedValue(new Error('missing previous record'));
    await expect(appendMeaningTransitionV2({ capturedHandle: handle, record: terminal, artifacts, writable: true, isCurrent: () => true })).rejects.toThrow(/missing previous/);
    expect(native.append).not.toHaveBeenCalled();
    const written = await verifyMeaningTransition(decision);
    if (written.status !== 'verified') throw new Error('a verified decision expected');
    native.readRecord.mockResolvedValue(written.markdown.replace('Review refund meaning', 'Changed sealed task'));
    await expect(appendMeaningTransitionV2({ capturedHandle: handle, record: terminal, artifacts, writable: true, isCurrent: () => true })).rejects.toThrow(/digest/);
    expect(native.append).not.toHaveBeenCalled();
  });
});
