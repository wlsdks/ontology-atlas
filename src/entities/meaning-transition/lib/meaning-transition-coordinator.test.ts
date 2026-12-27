import { describe, expect, it, vi } from 'vitest';

import type { AgentWorkReceipt } from '@/shared/lib/meaning-transition/agent-work-receipt';
import { meaningTransitionTextDigest } from '@/shared/lib/meaning-transition/tauri-meaning-transition';
import { buildProposalBinding } from '@/entities/knowledge-graph';
import { sessionWorkReceipt } from '@/tests/helpers/session-work-receipt';
import { askTextCommand } from '@/tests/helpers/text-commands';

import {
  createMeaningTransitionCoordinator,
  type MeaningTransitionDecisionInput,
  type MeaningTransitionReadback,
} from './meaning-transition-coordinator';

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) =>
  (await import('@/tests/helpers/text-commands')).textCommandRuntime(importOriginal));
vi.mock('@tauri-apps/api/core', async () => {
  const { invokeMeaningTransitionThroughRust } = await import('@/tests/helpers/meaning-transition-through-rust');
  return { invoke: invokeMeaningTransitionThroughRust, isTauri: () => true };
});

const ids = [
  '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000006',
];

const rawBefore = `---
uid: 20000000-0000-4000-8000-000000000001
kind: capability
title: Refund
description: Old rule
---

Refund body
`;

async function fixture(action: MeaningTransitionDecisionInput['action'] = 'accept_meaning'): Promise<MeaningTransitionDecisionInput> {
  const identity = { vaultId: '/vault', sessionGeneration: 3, userEventId: 'user-1', requestId: 7, toolCallId: 'tool-1' };
  const sourceRevision = `source:sha256:${'e'.repeat(64)}`;
  const beforeDigest = await meaningTransitionTextDigest(rawBefore);
  const binding = await buildProposalBinding({ identity, request: { outcome: 'Change refund policy', nonGoals: null },
    sourceRevision, meaningRevision: 'meaning:before', contentDigest: beforeDigest,
    rawInput: { slug: 'capabilities/refund', expected_mtime: 10, frontmatter: { description: 'New rule' } } });
  const digest = await meaningTransitionTextDigest(JSON.stringify(binding.request));
  return {
    identity,
    sessionId: 'session-1',
    task: { label: 'Change refund policy', digest },
    proposal: { digest: binding.digest as `sha256:${string}`, operation: 'patch_concept' as const, rowId: 'refund', target: 'capabilities/refund' },
    rawBefore,
    patch: { frontmatter: { description: 'New rule' } },
    action,
    reviewEvidence: { status: 'observed', proposalBinding: binding, source: { status: 'observed', rootPath: '/source',
      sourceId: `sha256:${'d'.repeat(64)}`, kind: 'git', revision: 'abc', fingerprint: `sha256:${'c'.repeat(64)}`,
      dirty: false, sourceBasisId: sourceRevision } },
    acpCorrelation: { status: 'observed' as const, server: 'ontology-atlas', tool: 'patch_concept' as const },
    rationale: null,
    acceptedGaps: [],
    isCurrent: () => true,
  } satisfies MeaningTransitionDecisionInput;
}

const receipt = (overrides: Partial<AgentWorkReceipt> = {}): AgentWorkReceipt => ({ ...sessionWorkReceipt(), ...overrides });

function harness(readback?: MeaningTransitionReadback) {
  let index = 0;
  const archive = vi.fn().mockResolvedValue(undefined);
  const read = vi.fn().mockResolvedValue(readback ?? { status: 'missing' });
  const coordinator = createMeaningTransitionCoordinator({
    archive,
    readback: read,
    now: () => `2026-09-14T08:0${index}:00.000Z`,
    newId: () => ids[index++]!,
  });
  return { coordinator, archive, read };
}

describe('meaning transition decision coordinator', () => {
  it('archives the action immediately and completes only from an exact allowed writer receipt and two matching readbacks', async () => {
    const input = await fixture();
    const expected = await askTextCommand<string>('vault_edit_patch_preview', { text: rawBefore, updates: [{ key: 'description', value: 'New rule' }], body: null });
    const { coordinator, archive, read } = harness({ status: 'available', content: expected, mtime: 10, contextId: 'vault-3' });
    const decision = await coordinator.recordDecision(input);
    expect(decision.status).toBe('archived');
    if (decision.status !== 'archived') return;
    expect(decision.record).toMatchObject({ phase: 'decision', outcome: 'accepted_unverified', meaningDecision: { action: 'accept_meaning' } });
    expect(archive).toHaveBeenCalledTimes(1);

    const terminal = await coordinator.recordTerminal({ decisionId: decision.record.decisionId, receipt: receipt(), isCurrent: () => true });
    expect(terminal.status).toBe('archived');
    if (terminal.status !== 'archived') return;
    expect(terminal.record).toMatchObject({ phase: 'terminal', outcome: 'accepted_complete',
      previous: { recordDigest: decision.record.recordDigest }, rowEvidence: [{ execution: 'completed', readback: 'matched' }] });
    expect(read).toHaveBeenCalledTimes(2);
    expect(terminal.record.git.source).toMatchObject({ status: 'unavailable' });
    expect(terminal.record.receipts).toEqual({ codeChecks: 'unknown', merge: 'unknown', deployment: 'unknown' });
  });

  it('rejects a receipt of another folder, and one read back from a folder, which names none', async () => {
    const { coordinator } = harness();
    const decision = await coordinator.recordDecision(await fixture());
    if (decision.status !== 'archived') throw new Error('decision expected');
    const refuse = (sent: AgentWorkReceipt) => expect(coordinator.recordTerminal({
      decisionId: decision.record.decisionId, receipt: sent, isCurrent: () => true })).rejects.toThrow(/origin/);
    await refuse(receipt({ origin: { ...receipt().origin!, vaultId: '/other-vault' } }));
    const { vaultId: _named, ...origin } = receipt().origin!;
    // @ts-expect-error -- the type already refuses a stored row; a caller that casts is refused here.
    await refuse({ ...receipt({ id: 'receipt-2' }), origin });
  });

  it('rejects wrong identity and receipts synthesized without explicit origin or writer correlation', async () => {
    const { coordinator } = harness();
    const decision = await coordinator.recordDecision(await fixture());
    if (decision.status !== 'archived') throw new Error('decision expected');
    await expect(coordinator.recordTerminal({ decisionId: decision.record.decisionId,
      receipt: receipt({ origin: { ...receipt().origin!, toolCallId: 'wrong' } }), isCurrent: () => true })).rejects.toThrow(/origin/);
    await expect(coordinator.recordTerminal({ decisionId: decision.record.decisionId,
      receipt: receipt({ id: 'receipt-2', updatedAt: '2026-09-14T08:02:00.000Z', origin: undefined }), isCurrent: () => true })).rejects.toThrow(/origin/);
    await expect(coordinator.recordTerminal({ decisionId: decision.record.decisionId,
      receipt: receipt({ id: 'receipt-3', updatedAt: '2026-09-14T08:03:00.000Z', writerCorrelation: undefined }), isCurrent: () => true })).rejects.toThrow(/correlated allowed writer/);
    const chain = receipt().writerCorrelation!;
    for (const [id, other] of [['receipt-4', { server: 'another-server' }], ['receipt-5', { tool: 'add_concept' }]] as const) {
      await expect(coordinator.recordTerminal({ decisionId: decision.record.decisionId,
        receipt: receipt({ id, writerCorrelation: { ...chain, ...other } }), isCurrent: () => true })).rejects.toThrow(/correlated allowed writer/);
    }
  });

  it('keeps a completed write partial when its agent never states the approval chain, and refuses one stated only later', async () => {
    const input = await fixture();
    input.acpCorrelation = { status: 'unavailable', reason: 'Structured request provenance was not captured.' };
    const expected = await askTextCommand<string>('vault_edit_patch_preview', { text: rawBefore, updates: [{ key: 'description', value: 'New rule' }], body: null });
    const { coordinator, read } = harness({ status: 'available', content: expected, mtime: 10, contextId: 'vault-3' });
    const decision = await coordinator.recordDecision(input);
    if (decision.status !== 'archived') throw new Error('decision expected');
    await expect(coordinator.recordTerminal({ decisionId: decision.record.decisionId, receipt: receipt(), isCurrent: () => true })).rejects.toThrow(/correlated allowed writer/);
    expect(read).not.toHaveBeenCalled();

    const terminal = await coordinator.recordTerminal({ decisionId: decision.record.decisionId, receipt: receipt({ id: 'receipt-2', writerCorrelation: undefined }), isCurrent: () => true });
    expect(terminal).toMatchObject({ record: { phase: 'terminal', outcome: 'accepted_partial',
      acpCorrelation: { status: 'unavailable', executionPermission: 'unknown' }, rowEvidence: [{ execution: 'completed', readback: 'matched', error: null }] } });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('does not create a transition for a semantic no-op and requires a real action', async () => {
    const input = await fixture();
    input.patch = { frontmatter: { description: 'Old rule' } };
    const { coordinator, archive } = harness();
    await expect(coordinator.recordDecision(input)).resolves.toEqual({ status: 'not_created', reason: 'no_semantic_delta' });
    expect(archive).not.toHaveBeenCalled();
    await expect(coordinator.recordDecision({ ...await fixture(), action: undefined as never })).rejects.toThrow(/explicit meaning action/);
  });

  it.each(['reject_meaning', 'defer_meaning'] as const)('records the supplied %s action without inventing acceptance', async (action) => {
    const { coordinator } = harness();
    const result = await coordinator.recordDecision(await fixture(action));
    expect(result.status).toBe('archived');
    if (result.status === 'archived') expect(result.record).toMatchObject({ meaningDecision: { action }, outcome: action === 'reject_meaning' ? 'rejected' : 'deferred' });
  });

  it('keeps completed writes partial when exact readback mismatches or is missing', async () => {
    for (const observation of [{ status: 'available', content: 'different', mtime: 10, contextId: 'vault-3' }, { status: 'missing' }] satisfies MeaningTransitionReadback[]) {
      const { coordinator } = harness(observation);
      const decision = await coordinator.recordDecision(await fixture());
      if (decision.status !== 'archived') throw new Error('decision expected');
      const terminal = await coordinator.recordTerminal({ decisionId: decision.record.decisionId, receipt: receipt(), isCurrent: () => true });
      if (terminal.status !== 'archived') throw new Error('terminal expected');
      expect(terminal.record.outcome).toBe('accepted_partial');
      expect(terminal.record.rowEvidence[0]?.readback).toBe(observation.status === 'missing' ? 'missing' : 'mismatched');
    }
    const failing = harness();
    failing.read.mockRejectedValue(new Error('native read failed'));
    const decision = await failing.coordinator.recordDecision(await fixture());
    if (decision.status !== 'archived') throw new Error('decision expected');
    const terminal = await failing.coordinator.recordTerminal({ decisionId: decision.record.decisionId, receipt: receipt(), isCurrent: () => true });
    if (terminal.status !== 'archived') throw new Error('terminal expected');
    expect(terminal.record.rowEvidence[0]).toMatchObject({ execution: 'completed', readback: 'missing', error: 'Fresh writer readback failed.' });
  });

  it('captures mutable inputs before awaiting, cancels stale context, and preserves retry identity', async () => {
    const input = await fixture();
    const { coordinator, archive } = harness();
    archive.mockRejectedValueOnce(new Error('archive unavailable')).mockResolvedValue(undefined);
    const pending = coordinator.recordDecision(input);
    input.patch.frontmatter!.description = 'mutated after action';
    await expect(pending).rejects.toThrow(/archive unavailable/);
    const retried = await coordinator.recordDecision(await fixture());
    if (retried.status !== 'archived') throw new Error('retry expected');
    const firstRecord = archive.mock.calls[0]![0].record;
    expect(retried.record.eventId).toBe(firstRecord.eventId);
    expect(retried.record.decisionId).toBe(firstRecord.decisionId);
    expect(retried.artifacts.find((artifact) => artifact.digest === retried.record.proposal.artifacts.preview.contentDigest)?.content).not.toContain('mutated after action');

    await expect(coordinator.recordTerminal({ decisionId: retried.record.decisionId, receipt: receipt(), isCurrent: () => false })).rejects.toThrow(/context changed/);
  });

  it('records rejected execution as not-run while retaining the separate meaning action', async () => {
    const { coordinator, read } = harness();
    const decision = await coordinator.recordDecision(await fixture('defer_meaning'));
    if (decision.status !== 'archived') throw new Error('decision expected');
    const terminal = await coordinator.recordTerminal({ decisionId: decision.record.decisionId,
      receipt: receipt({ decision: 'rejected', result: 'not-run', writerCorrelation: {
        status: 'verified', server: 'ontology-atlas', tool: 'patch_concept', toolCall: 'structured-mcp', approval: 'structured-mcp', terminal: 'not-observed',
      } }), isCurrent: () => true });
    if (terminal.status !== 'archived') throw new Error('terminal expected');
    expect(terminal.record).toMatchObject({ meaningDecision: { action: 'defer_meaning' }, acpCorrelation: { executionPermission: 'rejected' }, rowEvidence: [{ execution: 'not_run' }] });
    expect(read).not.toHaveBeenCalled();
  });

  it('deduplicates concurrent decisions and retries terminal publication with identical sealed bytes', async () => {
    const input = await fixture();
    const expected = await askTextCommand<string>('vault_edit_patch_preview', { text: rawBefore, updates: [{ key: 'description', value: 'New rule' }], body: null });
    const { coordinator, archive, read } = harness({ status: 'available', content: expected, mtime: 10, contextId: 'vault-3' });
    const [left, right] = await Promise.all([coordinator.recordDecision(input), coordinator.recordDecision(input)]);
    expect(left).toBe(right);
    expect(archive).toHaveBeenCalledTimes(1);
    if (left.status !== 'archived') throw new Error('decision expected');
    archive.mockRejectedValueOnce(new Error('archive interrupted')).mockResolvedValue(undefined);
    await expect(coordinator.recordTerminal({ decisionId: left.record.decisionId, receipt: receipt(), isCurrent: () => true })).rejects.toThrow(/archive interrupted/);
    const attempted = archive.mock.calls[1]![0].record;
    const retried = await coordinator.recordTerminal({ decisionId: left.record.decisionId, receipt: receipt(), isCurrent: () => true });
    if (retried.status !== 'archived') throw new Error('terminal expected');
    expect(retried.record).toEqual(attempted);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('takes a fresh Git observation for the terminal snapshot', async () => {
    const input = await fixture();
    const expected = await askTextCommand<string>('vault_edit_patch_preview', { text: rawBefore, updates: [{ key: 'description', value: 'New rule' }], body: null });
    let index = 0;
    const archive = vi.fn().mockResolvedValue(undefined);
    const observeGit = vi.fn()
      .mockResolvedValueOnce({ source: { status: 'observed', repositoryId: 'source', revision: 'a', dirty: false }, vault: { status: 'unavailable', reason: 'vault unknown' } })
      .mockResolvedValueOnce({ source: { status: 'observed', repositoryId: 'source', revision: 'b', dirty: true }, vault: { status: 'unavailable', reason: 'vault unknown' } });
    const coordinator = createMeaningTransitionCoordinator({ archive, observeGit,
      readback: async () => ({ status: 'available', content: expected, mtime: 10, contextId: 'vault-3' }),
      now: () => `2026-09-14T08:0${index}:00.000Z`, newId: () => ids[index++]! });
    const decisionResult = await coordinator.recordDecision(input);
    if (decisionResult.status !== 'archived') throw new Error('decision expected');
    expect(decisionResult.record.git.source).toMatchObject({ revision: 'a', dirty: false });
    const terminal = await coordinator.recordTerminal({ decisionId: decisionResult.record.decisionId, receipt: receipt(), isCurrent: () => true });
    if (terminal.status !== 'archived') throw new Error('terminal expected');
    expect(terminal.record.git.source).toMatchObject({ revision: 'b', dirty: true });
    expect(observeGit).toHaveBeenCalledTimes(2);
  });

  it('rejects changed decision or receipt bytes presented as the same retry identity', async () => {
    const { coordinator } = harness();
    const input = await fixture();
    const decisionResult = await coordinator.recordDecision(input);
    if (decisionResult.status !== 'archived') throw new Error('decision expected');
    await expect(coordinator.recordDecision({ ...input, rationale: 'changed retry rationale' })).rejects.toThrow(/sealed input/);
    const terminalReceipt = receipt({ result: 'failed', writerCorrelation: { ...receipt().writerCorrelation!, terminal: 'failed' } });
    await coordinator.recordTerminal({ decisionId: decisionResult.record.decisionId, receipt: terminalReceipt, isCurrent: () => true });
    await expect(coordinator.recordTerminal({ decisionId: decisionResult.record.decisionId,
      receipt: { ...terminalReceipt, items: [{ ...terminalReceipt.items[0]!, fields: ['title'] }] }, isCurrent: () => true })).rejects.toThrow(/immutable receipt/);
  });

  it('does not rewind the latest chain head when an older terminal snapshot is retried', async () => {
    const { coordinator } = harness();
    const decisionResult = await coordinator.recordDecision(await fixture());
    if (decisionResult.status !== 'archived') throw new Error('decision expected');
    const firstReceipt = receipt({ result: 'failed', updatedAt: '2026-09-14T08:01:00.000Z',
      writerCorrelation: { ...receipt().writerCorrelation!, terminal: 'failed' } });
    const first = await coordinator.recordTerminal({ decisionId: decisionResult.record.decisionId, receipt: firstReceipt, isCurrent: () => true });
    if (first.status !== 'archived') throw new Error('terminal expected');
    const secondReceipt = { ...firstReceipt, updatedAt: '2026-09-14T08:02:00.000Z', result: 'cancelled' as const,
      writerCorrelation: { ...firstReceipt.writerCorrelation!, terminal: 'cancelled' as const } };
    const second = await coordinator.recordTerminal({ decisionId: decisionResult.record.decisionId, receipt: secondReceipt, isCurrent: () => true });
    if (second.status !== 'archived') throw new Error('terminal expected');
    // Stopped after it was allowed: it may have written, so the record claims no failure.
    expect(second.record.rowEvidence[0]?.execution).toBe('unknown');
    await coordinator.recordTerminal({ decisionId: decisionResult.record.decisionId, receipt: firstReceipt, isCurrent: () => true });
    const thirdReceipt = { ...firstReceipt, updatedAt: '2026-09-14T08:03:00.000Z' };
    const third = await coordinator.recordTerminal({ decisionId: decisionResult.record.decisionId, receipt: thirdReceipt, isCurrent: () => true });
    if (third.status !== 'archived') throw new Error('terminal expected');
    expect(third.record.previous?.recordDigest).toBe(second.record.recordDigest);
  });
});
