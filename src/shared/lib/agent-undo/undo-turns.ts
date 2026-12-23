import { openAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';

import {
  beginUndoTurnNative,
  closeUndoGroupNative,
  endUndoTurnNative,
} from './tauri-agent-undo';

/**
 * The open undo turn of each conversation. A turn is ready from the moment its snapshot is taken
 * until it ends; a write asked about outside that window has no undo behind it.
 *
 * Groups close one scan at a time. A close asked for while a scan runs is folded into one more
 * scan after it, and a tool that started during a scan may have written partly into that scan, so
 * the next group joins it instead of standing apart.
 */
interface OpenUndoTurn {
  rootPath: string;
  turnId: string;
  queue: Promise<void>;
  scanning: boolean;
  closeAgain: boolean;
  toolStartedDuringScan: boolean;
  joinNext: boolean;
  closeWriteWindow: () => void;
}

export type UndoTurnStart = { ready: true; turnId: string } | { ready: false; reason: string };

const openTurns = new Map<string, OpenUndoTurn>();
const listeners = new Set<(conversationId: string) => void>();
/** The folder of every undo turn from the ask for its snapshot until its record closed, by conversation. */
const openRoots = new Map<string, string>();
const openListeners = new Set<() => void>();

function reasonOf(error: unknown): string {
  return failureCodeOf(error) ?? 'store-unavailable';
}

function announce(conversationId: string) {
  for (const listener of listeners) listener(conversationId);
}

/** True once the snapshot of the conversation's current turn succeeded, until that turn ends. */
export function isUndoReady(conversationId: string): boolean {
  return openTurns.has(conversationId);
}

function setOpenRoot(conversationId: string, rootPath: string | null) {
  if (rootPath === null ? !openRoots.delete(conversationId) : openRoots.get(conversationId) === rootPath) return;
  if (rootPath !== null) openRoots.set(conversationId, rootPath);
  for (const listener of openListeners) listener();
}

/**
 * Whether an agent's undo turn is open in this folder. The store takes one at a time, so another
 * conversation's turn started now would have no undo. It sees the API-key conversation and the
 * map's investigations, which report their turns nowhere else. It misses a turn whose snapshot
 * failed: that one has no undo to protect, and asks before each write.
 */
export function undoTurnOpenIn(rootPath: string): boolean {
  for (const open of openRoots.values()) if (open === rootPath) return true;
  return false;
}

/** Calls `listener` whenever an undo turn opens or its record closes. */
export function subscribeToOpenUndoTurns(listener: () => void): () => void {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
}

/** Calls `listener` with the conversation whose changes moved: a turn ended or an undo ran. */
export function subscribeToUndoChanges(listener: (conversationId: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function announceUndoChanges(conversationId: string): void {
  announce(conversationId);
}

/**
 * Takes the turn's snapshot. Never rejects: a turn without undo learns why and asks for each write.
 * With `writesThroughApp` the agent's writes come through the app's own write commands.
 */
export async function beginUndoTurn(
  rootPath: string,
  conversationId: string,
  { writesThroughApp = false }: { writesThroughApp?: boolean } = {},
): Promise<UndoTurnStart> {
  openTurns.get(conversationId)?.closeWriteWindow();
  openTurns.delete(conversationId);
  setOpenRoot(conversationId, rootPath);
  try {
    const begun = await beginUndoTurnNative(rootPath, conversationId, writesThroughApp);
    openTurns.set(conversationId, {
      rootPath,
      turnId: begun.turnId,
      queue: Promise.resolve(),
      scanning: false,
      closeAgain: false,
      toolStartedDuringScan: false,
      joinNext: false,
      closeWriteWindow: openAppWriteWindow(rootPath),
    });
    // The close of this conversation's previous turn may have cleared it meanwhile.
    setOpenRoot(conversationId, rootPath);
    return { ready: true, turnId: begun.turnId };
  } catch (error) {
    setOpenRoot(conversationId, null);
    return { ready: false, reason: reasonOf(error) };
  }
}

/** A tool of the turn started; if a group is being scanned, the next group joins that one. */
export function noteUndoToolStarted(conversationId: string): void {
  const turn = openTurns.get(conversationId);
  if (turn?.scanning) turn.toolStartedDuringScan = true;
}

async function scanGroup(conversationId: string, turn: OpenUndoTurn): Promise<void> {
  do {
    turn.closeAgain = false;
    turn.scanning = true;
    turn.toolStartedDuringScan = false;
    const joinLatest = turn.joinNext;
    try {
      await closeUndoGroupNative(turn.rootPath, conversationId, turn.turnId, joinLatest);
      turn.joinNext = turn.toolStartedDuringScan;
    } catch {
      // What this scan missed is still on disk, so the next scan or the turn's end records it.
      turn.joinNext = true;
    } finally {
      turn.scanning = false;
    }
  } while (turn.closeAgain);
}

/** Closes a write group of the open turn: what the files hold now that a write finished. */
export function closeUndoGroup(conversationId: string): void {
  const turn = openTurns.get(conversationId);
  if (!turn) return;
  if (turn.scanning) {
    turn.closeAgain = true;
    return;
  }
  turn.queue = turn.queue.then(() => scanGroup(conversationId, turn));
}

/**
 * Ends the turn `beginUndoTurn` named: its last group closes and the list of changes moves. A turn
 * stopped mid-write ends late, when the conversation's next one may be open; that one stays.
 */
export async function endUndoTurn(conversationId: string, turnId: string): Promise<void> {
  const turn = openTurns.get(conversationId);
  if (turn?.turnId !== turnId) return;
  openTurns.delete(conversationId);
  await turn.queue;
  try {
    await endUndoTurnNative(turn.rootPath, conversationId, turn.turnId, turn.joinNext);
  } finally {
    turn.closeWriteWindow();
    // A turn of the same conversation may have opened while this one's record closed.
    if (!openTurns.has(conversationId)) setOpenRoot(conversationId, null);
    announce(conversationId);
  }
}
