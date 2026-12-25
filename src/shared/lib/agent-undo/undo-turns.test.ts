import { afterEach, describe, expect, it, vi } from 'vitest';

import { beginUndoTurn, closeUndoGroup, endUndoTurn, isUndoReady, noteAppKeptUndoTurn, noteUndoToolSettled, noteUndoToolStarted, setAsideOthersChanges, subscribeToOpenUndoTurns, subscribeToUndoChanges, undoTurnOpenIn } from './undo-turns';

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
    expect(tauri.invoke).toHaveBeenLastCalledWith('agent_undo_end_turn', { rootPath: '/vault', conversationId: 'chat-a', turnId: '1', joinLatest: false, agentSinceMs: expect.any(Number), agentAtWork: false });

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
    noteUndoToolStarted('chat-c', 'edit', true);
    closeUndoGroup('chat-c');
    closeUndoGroup('chat-c');
    first.resolve(1);
    await endUndoTurn('chat-c', '1');

    const closes = tauri.invoke.mock.calls.filter(([command]) => command === 'agent_undo_close_group');
    expect(closes.map(([, args]) => (args as { joinLatest: boolean }).joinLatest)).toEqual([false, true]);
    expect(tauri.invoke.mock.calls.at(-1)?.[0]).toBe('agent_undo_end_turn');
  });

  describe('when the agent could have written', () => {
    /** The window of each scan in order, the turn's end last. */
    const windows = () => tauri.invoke.mock.calls.slice(1).map(([, args]) => {
      const { agentSinceMs, agentAtWork } = args as { agentSinceMs: number; agentAtWork: boolean };
      return agentAtWork ? agentSinceMs : 'quiet';
    });
    async function begin(conversationId: string) {
      vi.useFakeTimers({ now: 10_000, toFake: ['Date'] });
      tauri.invoke.mockResolvedValueOnce(begun).mockResolvedValue(0);
      await beginUndoTurn('/vault', conversationId);
    }
    afterEach(() => vi.useRealTimers());

    it('sets others\' changes apart before a write, and counts the write from then', async () => {
      await begin('w1');
      noteUndoToolStarted('w1', 'edit', true);
      vi.setSystemTime(50_000);
      await setAsideOthersChanges('w1', 'edit');
      noteUndoToolSettled('w1', 'edit', true);
      closeUndoGroup('w1');
      await endUndoTurn('w1', '1');
      expect(windows()).toEqual(['quiet', 49_980, 'quiet']);
    });

    it('keeps the first write\'s own scan when the next write follows at once', async () => {
      await begin('w2');
      for (const [id, at] of [['one', 20_000], ['two', 30_000]] as const) {
        vi.setSystemTime(at);
        await setAsideOthersChanges('w2', id);
        noteUndoToolSettled('w2', id, true);
        closeUndoGroup('w2');
      }
      await endUndoTurn('w2', '1');
      expect(windows()).toEqual(['quiet', 19_980, 'quiet', 29_980, 'quiet']);
    });

    it('keeps the start of a tool that ran during a scan, ended or still at work', async () => {
      await begin('w3');
      const scan = deferred();
      tauri.invoke.mockReturnValueOnce(scan.promise);
      closeUndoGroup('w3');
      await vi.waitFor(() => expect(tauri.invoke).toHaveBeenCalledTimes(2));
      vi.setSystemTime(10_000);
      noteUndoToolStarted('w3', 'shell', true);
      noteUndoToolSettled('w3', 'shell', true);
      closeUndoGroup('w3');
      vi.setSystemTime(20_000);
      noteUndoToolStarted('w3', 'long', true);
      const asking = setAsideOthersChanges('w3', 'edit');
      scan.resolve(0);
      await asking;
      noteUndoToolSettled('w3', 'edit', true);
      noteUndoToolSettled('w3', 'long', true);
      await endUndoTurn('w3', '1');
      expect(windows()).toEqual(['quiet', 8_000, 18_000]);
    });

    it('counts a tool from its first row when that row said it only reads', async () => {
      await begin('w4');
      noteUndoToolStarted('w4', 'tool', false);
      vi.setSystemTime(20_000);
      noteUndoToolSettled('w4', 'tool', true);
      await endUndoTurn('w4', '1');
      expect(windows()).toEqual([8_000]);
    });

    it('counts a tool heard of only at its end, and a scan the app refused, from the last scan that was taken', async () => {
      await begin('w6');
      vi.setSystemTime(20_000);
      closeUndoGroup('w6');
      await new Promise((resolve) => { setTimeout(resolve); });
      vi.setSystemTime(90_000);
      noteUndoToolSettled('w6', 'late', true);
      tauri.invoke.mockRejectedValueOnce('folder-unreadable');
      closeUndoGroup('w6');
      await endUndoTurn('w6', '1');
      expect(windows()).toEqual(['quiet', 20_000, 20_000]);
    });

    it('does not read a slow folder again before a write', async () => {
      await begin('w5');
      vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValueOnce(5_000);
      closeUndoGroup('w5');
      await vi.waitFor(() => expect(tauri.invoke).toHaveBeenCalledTimes(2));
      await Promise.resolve();
      vi.setSystemTime(10_000);
      await setAsideOthersChanges('w5', 'edit');
      expect(tauri.invoke).toHaveBeenCalledTimes(2);
      await endUndoTurn('w5', '1');
      expect(windows()).toEqual(['quiet', 8_000]);
    });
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

describe('a turn whose undo the app keeps', () => {
  it('has its folder open until it ends, and then tells that the changes moved', () => {
    const heard = vi.fn();
    const stop = subscribeToUndoChanges(heard);
    const turn = noteAppKeptUndoTurn('/kept', 'kept-a');
    turn.opened(true);
    expect(undoTurnOpenIn('/kept')).toBe(true);
    turn.ended();
    expect(undoTurnOpenIn('/kept')).toBe(false);
    expect(heard).toHaveBeenCalledWith('kept-a');
    stop();
  });

  it('leaves the folder open to the next turn when a stopped one ends late, and closes it when no copy was taken', () => {
    const stopped = noteAppKeptUndoTurn('/kept', 'kept-b');
    const next = noteAppKeptUndoTurn('/kept', 'kept-b');
    stopped.ended();
    expect(undoTurnOpenIn('/kept')).toBe(true);
    next.opened(false);
    expect(undoTurnOpenIn('/kept')).toBe(false);
  });
});
