import { afterEach, describe, expect, it, vi } from 'vitest';

import { wroteInApp } from '@/shared/lib/edit-provenance/app-write-windows';

import type { AcpEvent } from '../conversation/acp-events';
import { beforeTurnWrite, finishTurnUndo, noteTurnUndoTool, settleTurnUndoTool, startTurnUndo } from './turn-undo';

const undo = vi.hoisted(() => ({
  beginUndoTurn: vi.fn(),
  closeUndoGroup: vi.fn(),
  endUndoTurn: vi.fn(() => Promise.resolve()),
  isAgentUndoAvailable: vi.fn(() => true),
  isUndoReady: vi.fn(() => false),
  noteUndoToolSettled: vi.fn(),
  noteUndoToolStarted: vi.fn(),
  setAsideOthersChanges: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/shared/lib/agent-undo', () => undo);

const tool = (id: string, toolKind: string, status: string): AcpEvent => ({ kind: 'tool', id, title: id, toolKind, status });
const start = { runtimeId: 'claude', sessionId: 's', vaultRoot: '/vault', userEventId: 'u', text: 'go', startedAt: '' };

describe('turn undo', () => {
  afterEach(() => vi.clearAllMocks());

  it('closes a group only once no tool of the turn still runs and one that may write settled', () => {
    const events: AcpEvent[] = [
      { kind: 'user', id: 'old', text: 'before' },
      tool('stale', 'edit', 'pending'),
      { kind: 'user', id: 'u', text: 'go' },
      tool('edit-1', 'edit', 'completed'),
      tool('read-1', 'read', 'in_progress'),
    ];
    settleTurnUndoTool('s', events, 'u', 'edit-1');
    expect(undo.closeUndoGroup).not.toHaveBeenCalled();

    events[4] = tool('read-1', 'read', 'completed');
    settleTurnUndoTool('s', events, 'u', 'read-1');
    expect(undo.closeUndoGroup).toHaveBeenCalledTimes(1);

    events.push(tool('read-2', 'read', 'completed'));
    settleTurnUndoTool('s', events, 'u', 'read-2');
    expect(undo.closeUndoGroup).toHaveBeenCalledTimes(1);
  });

  it('takes a subagent for a writer and a reading tool for none, by the kind the tool ended with', async () => {
    for (const kind of ['read', 'think', 'execute']) noteTurnUndoTool('s', { id: kind, toolKind: kind, status: 'pending' });
    noteTurnUndoTool('s', { id: 'late', toolKind: 'edit', status: 'completed' });
    expect(undo.noteUndoToolStarted.mock.calls).toEqual([['s', 'read', false], ['s', 'think', true], ['s', 'execute', true]]);
    settleTurnUndoTool('s', [{ kind: 'user', id: 'u', text: 'go' }, tool('t', 'edit', 'completed')], 'u', 't');
    expect(undo.noteUndoToolSettled).toHaveBeenCalledWith('s', 't', true);
    await beforeTurnWrite('s', 'r', 'read');
    expect(undo.setAsideOthersChanges).not.toHaveBeenCalled();
    await beforeTurnWrite('s', 'x', 'execute');
    expect(undo.setAsideOthersChanges).toHaveBeenCalledWith('s', 'x');
  });

  it('counts the writes of a turn without undo as ours until it ends, and a later one as made outside', async () => {
    vi.useFakeTimers({ now: 10_000 });
    undo.beginUndoTurn.mockResolvedValueOnce({ ready: false, reason: 'turn-open-elsewhere' });
    await startTurnUndo(start, () => true, vi.fn());
    vi.setSystemTime(20_000);
    finishTurnUndo('s', null, vi.fn());
    vi.useRealTimers();
    expect([9_000, 15_000, 21_000].map((atMs) => wroteInApp('/vault', atMs))).toEqual([false, true, false]);
  });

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
