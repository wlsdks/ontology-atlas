import { afterEach, describe, expect, it, vi } from 'vitest';

import { startTurnUndo } from './turn-undo';

const undo = vi.hoisted(() => ({
  beginUndoTurn: vi.fn(),
  endUndoTurn: vi.fn(() => Promise.resolve()),
  isAgentUndoAvailable: vi.fn(() => true),
  isUndoReady: vi.fn(() => false),
}));
vi.mock('@/shared/lib/agent-undo', () => undo);

const start = { runtimeId: 'claude', sessionId: 's', vaultRoot: '/vault', userEventId: 'u', text: 'go', startedAt: '' };

describe('turn undo', () => {
  afterEach(() => vi.clearAllMocks());

  it('says why a turn has no undo, and ends a snapshot whose turn is already gone', async () => {
    const push = vi.fn();
    undo.beginUndoTurn.mockResolvedValueOnce({ ready: false, reason: 'vault-too-large' });
    expect(await startTurnUndo(start, () => true, push)).toEqual({ toldWhy: true, turnId: null });
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ kind: 'notice', text: 'undo-unavailable', detail: 'vault-too-large' }));

    undo.beginUndoTurn.mockResolvedValueOnce({ ready: true, turnId: '2' });
    expect(await startTurnUndo(start, () => false, push)).toEqual({ toldWhy: false, turnId: null });
    expect(undo.endUndoTurn).toHaveBeenCalledWith('s', '2');
    expect(push).toHaveBeenCalledTimes(1);
  });
});
