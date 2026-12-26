import { openAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';

import {
  beginUndoTurnNative,
  closeUndoGroupNative,
  endUndoTurnNative,
  type AgentWindow,
} from './tauri-agent-undo';

/** A tool's start reaches the page after the tool began. */
const ANNOUNCED_LATE_BY_MS = 2_000;
/** A disk's clock may stand a few milliseconds behind the page's. */
const CLOCK_STEP_MS = 20;
const SLOW_SCAN_MS = 1_000;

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
  /** When the last scan began that the store took. */
  scannedAtMs: number;
  /** The tools at work now, by id. */
  running: Map<string, { sinceMs: number; mayWrite: boolean }>;
  /** When the first of the tools that ended since the last scan started. */
  unscannedSinceMs: number | null;
  lastScanMs: number;
  closeWriteWindow: () => void;
}

export type UndoTurnStart = { ready: true; turnId: string } | { ready: false; reason: string };

const openTurns = new Map<string, OpenUndoTurn>();
const listeners = new Set<(conversationId: string) => void>();
/** The folder of every undo turn from the ask for its snapshot until its record closed, by conversation. */
const openRoots = new Map<string, string>();
const openListeners = new Set<() => void>();
/** The conversations whose open turn the app keeps the undo of, each with that turn. */
const appKeptTurns = new Map<string, { isTaken: boolean | null }>();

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

/** Whether the turn that runs can be undone; null until the app that keeps its undo told. */
export function undoStands(conversationId: string): boolean | null {
  if (openTurns.has(conversationId)) return true;
  const kept = appKeptTurns.get(conversationId);
  return kept ? kept.isTaken : false;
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
  const beganMs = Date.now();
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
      scannedAtMs: beganMs,
      running: new Map(),
      unscannedSinceMs: null,
      lastScanMs: 0,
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

/**
 * A turn whose undo record the app opens and closes by itself: the built-in agent's, or one of an agent in a terminal. `opened` says
 * whether it was taken; `ended` comes once the app closed it.
 */
export function noteAppKeptUndoTurn(rootPath: string, conversationId: string): { opened: (isTaken: boolean) => void; ended: () => void } {
  let closeWriteWindow: (() => void) | null = null;
  const turn: { isTaken: boolean | null } = { isTaken: null };
  appKeptTurns.set(conversationId, turn);
  setOpenRoot(conversationId, rootPath);
  // A stopped turn may end after the conversation's next one began; that one's folder stays open.
  const leaveFolder = () => {
    if (appKeptTurns.get(conversationId) !== turn) return;
    appKeptTurns.delete(conversationId);
    setOpenRoot(conversationId, null);
  };
  return {
    opened(isTaken) {
      turn.isTaken = isTaken;
      if (isTaken) closeWriteWindow ??= openAppWriteWindow(rootPath);
      else leaveFolder();
    },
    ended() {
      leaveFolder();
      if (!closeWriteWindow) return;
      closeWriteWindow();
      announce(conversationId);
    },
  };
}

/**
 * A tool of the turn started; if a group is being scanned, the next group joins that one. A tool
 * that only reads is kept too, as its row may turn out to be a writing one's.
 */
export function noteUndoToolStarted(conversationId: string, toolId: string, mayWrite: boolean): void {
  const turn = openTurns.get(conversationId);
  if (!turn) return;
  const known = turn.running.get(toolId);
  turn.running.set(toolId, { sinceMs: known?.sinceMs ?? Date.now() - ANNOUNCED_LATE_BY_MS, mayWrite: mayWrite || known?.mayWrite === true });
  if (mayWrite && turn.scanning) turn.toolStartedDuringScan = true;
}

/** A tool ended: what it may have written since it started is the agent's in the next scan. */
export function noteUndoToolSettled(conversationId: string, toolId: string, mayWrite: boolean): void {
  const turn = openTurns.get(conversationId);
  if (!turn) return;
  const started = turn.running.get(toolId);
  turn.running.delete(toolId);
  if (!mayWrite && started?.mayWrite !== true) return;
  turn.unscannedSinceMs = Math.min(turn.unscannedSinceMs ?? Infinity, started?.sinceMs ?? turn.scannedAtMs);
}

const isAnotherAtWork = (turn: OpenUndoTurn, toolId: string) =>
  turn.unscannedSinceMs !== null || [...turn.running].some(([id, tool]) => id !== toolId && tool.mayWrite);

/**
 * Before the app lets `toolId` write: with no other tool at work, what changed since the last scan
 * is someone else's, so it is set apart first and this tool's writes count from now. A folder too
 * slow to read twice for each write is not read here. Never rejects.
 */
export async function setAsideOthersChanges(conversationId: string, toolId: string): Promise<void> {
  const turn = openTurns.get(conversationId);
  if (!turn) return;
  noteUndoToolStarted(conversationId, toolId, true);
  if (turn.lastScanMs > SLOW_SCAN_MS) return;
  await turn.queue;
  if (isAnotherAtWork(turn, toolId)) return;
  turn.running.delete(toolId);
  closeUndoGroup(conversationId);
  await turn.queue;
  turn.running.set(toolId, { sinceMs: Date.now() - CLOCK_STEP_MS, mayWrite: true });
}

/** Takes the span the next scan judges by. A tool still at work keeps its start for the scan after. */
function takeAgentWindow(turn: OpenUndoTurn): AgentWindow {
  const starts = [...turn.running.values()].filter((tool) => tool.mayWrite).map((tool) => tool.sinceMs);
  if (turn.unscannedSinceMs !== null) starts.push(turn.unscannedSinceMs);
  turn.unscannedSinceMs = null;
  return starts.length > 0
    ? { sinceMs: Math.min(...starts), atWork: true }
    : { sinceMs: Date.now() - CLOCK_STEP_MS, atWork: false };
}

async function scanGroup(conversationId: string, turn: OpenUndoTurn): Promise<void> {
  do {
    turn.closeAgain = false;
    turn.scanning = true;
    turn.toolStartedDuringScan = false;
    const joinLatest = turn.joinNext;
    const agent = takeAgentWindow(turn);
    const startedAt = performance.now();
    const scannedAtMs = Date.now();
    try {
      await closeUndoGroupNative(turn.rootPath, conversationId, turn.turnId, joinLatest, agent);
      turn.joinNext = turn.toolStartedDuringScan;
      turn.scannedAtMs = scannedAtMs;
    } catch {
      // What this scan missed is still on disk, so the next scan or the turn's end records it.
      turn.joinNext = true;
      if (agent.atWork) turn.unscannedSinceMs = Math.min(turn.unscannedSinceMs ?? Infinity, agent.sinceMs);
    } finally {
      turn.scanning = false;
      turn.lastScanMs = performance.now() - startedAt;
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
    await endUndoTurnNative(turn.rootPath, conversationId, turn.turnId, turn.joinNext, takeAgentWindow(turn));
  } finally {
    turn.closeWriteWindow();
    // A turn of the same conversation may have opened while this one's record closed.
    if (!openTurns.has(conversationId)) setOpenRoot(conversationId, null);
    announce(conversationId);
  }
}
