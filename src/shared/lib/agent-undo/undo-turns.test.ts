import { afterEach, describe, expect, it, vi } from 'vitest';

import { beginUndoTurn, closeUndoGroup, endUndoTurn, isUndoReady, noteUndoToolStarted, subscribeToOpenUndoTurns, undoTurnOpenIn } from './undo-turns';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn(() => true) }));
vi.mock('@tauri-apps/api/core', () => tauri);

const begun = { turnId: '1', cost: { files: 1, readFiles: 1, readBytes: 1, storedBytes: 1 }, elapsedMs: 1, storeBytes: 1 };

function deferred() {
  let resolve: (value: number) => void = () => undefined;
  const promise = new Promise<number>((settle) => { resolve = settle; });
  return { promise, resolve };
}

describe('undo turns', () => {
  afterEach(() => {
    tauri.invoke.mockReset();
  });

  it('is ready from a taken snapshot until the turn ends, and never after a refused one', async () => {
    tauri.invoke.mockResolvedValueOnce(begun);
    expect(await beginUndoTurn('/vault', 'chat-a')).toEqual({ ready: true, turnId: '1' });
    expect(isUndoReady('chat-a')).toBe(true);
    expect(isUndoReady('chat-b')).toBe(false);

    tauri.invoke.mockResolvedValueOnce(undefined);
    await endUndoTurn('chat-a', '1');
    expect(isUndoReady('chat-a')).toBe(false);
    expect(tauri.invoke).toHaveBeenLastCalledWith('agent_undo_end_turn', { rootPath: '/vault', conversationId: 'chat-a', turnId: '1', joinLatest: false });

    tauri.invoke.mockRejectedValueOnce('turn-open-elsewhere');
    expect(await beginUndoTurn('/vault', 'chat-a')).toEqual({ ready: false, reason: 'turn-open-elsewhere' });
    expect(isUndoReady('chat-a')).toBe(false);
  });

  it('folds closes asked during a scan into one more scan, which joins a group a tool started in', async () => {
    tauri.invoke.mockResolvedValueOnce(begun);
    await beginUndoTurn('/vault', 'chat-c');
    const first = deferred();
    tauri.invoke.mockReturnValueOnce(first.promise).mockResolvedValue(0);

    closeUndoGroup('chat-c');
    await vi.waitFor(() => expect(tauri.invoke).toHaveBeenCalledTimes(2));
    noteUndoToolStarted('chat-c');
    closeUndoGroup('chat-c');
    closeUndoGroup('chat-c');
    first.resolve(1);
    await endUndoTurn('chat-c', '1');

    const closes = tauri.invoke.mock.calls.filter(([command]) => command === 'agent_undo_close_group');
    expect(closes.map(([, args]) => (args as { joinLatest: boolean }).joinLatest)).toEqual([false, true]);
    expect(tauri.invoke.mock.calls.at(-1)?.[0]).toBe('agent_undo_end_turn');
  });

  it('says a folder has an open turn from the ask for its snapshot until its record closed, and tells both', async () => {
    const told = vi.fn();
    const stop = subscribeToOpenUndoTurns(told);
    const snapshot = Promise.withResolvers<typeof begun>();
    tauri.invoke.mockReturnValueOnce(snapshot.promise);
    const beginning = beginUndoTurn('/vault', 'chat-d');
    expect(undoTurnOpenIn('/vault')).toBe(true);
    expect(undoTurnOpenIn('/other')).toBe(false);
    snapshot.resolve(begun);
    await beginning;

    const record = deferred();
    tauri.invoke.mockReturnValueOnce(record.promise);
    const ending = endUndoTurn('chat-d', '1');
    expect(isUndoReady('chat-d')).toBe(false);
    expect(undoTurnOpenIn('/vault')).toBe(true);
    record.resolve(0);
    await ending;
    expect(undoTurnOpenIn('/vault')).toBe(false);
    expect(told).toHaveBeenCalledTimes(2);
    stop();
  });

  it('says a folder has no open turn once its snapshot was refused', async () => {
    tauri.invoke.mockRejectedValueOnce('vault-too-large');
    await beginUndoTurn('/vault', 'chat-e');
    expect(undoTurnOpenIn('/vault')).toBe(false);
  });

  it('leaves the next turn open when an earlier one ends late', async () => {
    tauri.invoke.mockResolvedValueOnce({ ...begun, turnId: '1' }).mockResolvedValueOnce({ ...begun, turnId: '2' }).mockResolvedValue(undefined);
    await beginUndoTurn('/vault', 'chat-f');
    await beginUndoTurn('/vault', 'chat-f');

    await endUndoTurn('chat-f', '1');
    expect([isUndoReady('chat-f'), undoTurnOpenIn('/vault')]).toEqual([true, true]);
    expect(tauri.invoke).toHaveBeenCalledTimes(2);

    await endUndoTurn('chat-f', '2');
    expect(tauri.invoke).toHaveBeenLastCalledWith('agent_undo_end_turn', expect.objectContaining({ turnId: '2' }));
    expect(isUndoReady('chat-f')).toBe(false);
  });
});
