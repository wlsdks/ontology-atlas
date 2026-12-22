import { beforeEach, describe, expect, it, vi } from 'vitest';

const undo = vi.hoisted(() => ({ ready: true, tracked: true, asked: [] as string[][] }));
vi.mock('@/shared/lib/agent-undo', () => ({
  isUndoReady: () => undo.ready,
  isTrackedByUndo: async (_rootPath: string, paths: readonly string[]) => { undo.asked.push([...paths]); return undo.tracked; },
}));

import { decideGate, type GateContext, type GatedToolCall } from './write-gate';

const CONTEXT: GateContext = { vaultPath: '/vault', conversationId: 'c1', askEveryWrite: false };

function toolCall(name: string, args: Record<string, unknown>, gate: 'read' | 'write', previews = false): GatedToolCall {
  return { seq: 2, kind: 'toolCall', callId: 'toolu_1', name, args, gate, previews };
}

const PATCH = toolCall('patch_concept', { slug: 'capabilities/payment', body: 'Charges a card.' }, 'write');

beforeEach(() => {
  undo.ready = true;
  undo.tracked = true;
  undo.asked = [];
});

describe('decideGate', () => {
  it('sends a read whose paths stay in the opened folders', async () => {
    expect(await decideGate(toolCall('list_concepts', { limit: 3 }, 'read'), CONTEXT)).toEqual({ answer: { kind: 'read', send: true }, heldBecause: null });
  });

  it('refuses a read of a folder outside the opened ones', async () => {
    const decision = await decideGate(toolCall('analyze_repo_structure', { rootPath: '/Users/someone' }, 'read'), CONTEXT);
    expect(decision.answer).toEqual({ kind: 'read', send: false });
  });

  it('applies an in-vault edit the policy passes once the snapshot is taken and the store copies its file', async () => {
    expect(await decideGate(PATCH, CONTEXT)).toEqual({ answer: { kind: 'write', apply: true, mayPreview: false }, heldBecause: null });
    expect(undo.asked).toEqual([['capabilities/payment.md']]);
  });

  it('holds every write while Ask before every write is on, and says so', async () => {
    const decision = await decideGate(PATCH, { ...CONTEXT, askEveryWrite: true });
    expect(decision).toEqual({ answer: { kind: 'write', apply: false, mayPreview: false }, heldBecause: 'ask-every-write' });
    expect(undo.asked).toEqual([]);
  });

  it('holds a write while the conversation has no undo snapshot, and says so', async () => {
    undo.ready = false;
    expect((await decideGate(PATCH, CONTEXT)).heldBecause).toBe('undo-not-ready');
  });

  it('holds an edit whose file the undo store does not copy', async () => {
    undo.tracked = false;
    expect(await decideGate(PATCH, CONTEXT)).toEqual({ answer: { kind: 'write', apply: false, mayPreview: false }, heldBecause: null });
  });

  it('holds a write whose files its arguments do not name, without asking the store', async () => {
    const decision = await decideGate(toolCall('patch_concept', { slug: 'capabilities\\..\\secret', body: 'x' }, 'write'), CONTEXT);
    expect(decision.answer).toMatchObject({ apply: false });
    expect(undo.asked).toEqual([]);
  });

  it('lets a binding of the opened folder be previewed before the card', async () => {
    const decision = await decideGate(toolCall('connect_project_source', { projectSlug: 'projects/app', rootPath: '/vault' }, 'write', true), { ...CONTEXT, askEveryWrite: true });
    expect(decision.answer).toEqual({ kind: 'write', apply: false, mayPreview: true });
  });

  it('previews nothing for a binding of a folder outside the opened ones', async () => {
    const decision = await decideGate(toolCall('connect_project_source', { projectSlug: 'projects/app', rootPath: '/elsewhere', confirm: true }, 'write', true), CONTEXT);
    expect(decision.answer).toEqual({ kind: 'write', apply: false, mayPreview: false });
  });

  it.each([{}, { confirm: false }, { confirm: true }, { rootPath: null }, { rootPath: null, confirm: true }])(
    'neither previews nor applies a binding that names no folder (%j)', async (left) => {
      const decision = await decideGate(toolCall('connect_project_source', { projectSlug: 'projects/app', ...left }, 'write', true), CONTEXT);
      expect(decision.answer).toEqual({ kind: 'write', apply: false, mayPreview: false });
    });

  it('never applies a preview the model asked for, and asks the policy nothing', async () => {
    const decision = await decideGate(toolCall('connect_project_source', { projectSlug: 'projects/app', rootPath: '/vault', confirm: false }, 'write', true), { ...CONTEXT, askEveryWrite: true });
    expect(decision).toEqual({ answer: { kind: 'write', apply: false, mayPreview: true }, heldBecause: null });
  });
});
