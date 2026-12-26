import { invoke, isTauri } from '@tauri-apps/api/core';

import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { codedFailure, failureDetailOf } from '@/shared/lib/failures/failure-code';

/** Mirrors `src-tauri/crates/agent-undo/`, which owns the contract. */
export interface UndoScanCost {
  files: number;
  readFiles: number;
  readBytes: number;
  storedBytes: number;
}

export interface UndoTurnBegun {
  turnId: string;
  cost: UndoScanCost;
  elapsedMs: number;
  storeBytes: number;
}

export type UndoFileChange = 'created' | 'modified' | 'deleted';

/**
 * Why a file keeps its group from being put back: it was edited since, a later write of the same
 * conversation changed it too, or only the letter case of its name changed and this disk opens the
 * file under both spellings.
 */
export type UndoHeldBack = 'edited' | 'unsaved' | 'laterWrite' | 'letterCase';

export interface UndoChangedFile {
  path: string;
  change: UndoFileChange;
  heldBack: UndoHeldBack | null;
}

/** The files one write changed together; Undo puts all of them back or none. */
export interface UndoChangedGroup {
  id: string;
  turn: number;
  undone: boolean;
  /** An undo of it was cut short: some files may be back and the rest not. Undo again finishes it. */
  undoUnfinished: boolean;
  /** The agent was at work so long that a save another program made meanwhile may be in here too. */
  mayHoldOthers: boolean;
  files: UndoChangedFile[];
}

export interface UndoConversationChanges {
  conversationId: string;
  /** Oldest first. */
  groups: UndoChangedGroup[];
  /** The last turn's final scan failed; its changes join the list when the next turn starts. */
  unrecorded: boolean;
  /**
   * The app closed during a turn of this conversation, and files changed after its last listed write:
   * by the agent or by anyone else, nobody can tell. No names when the folder could not be read.
   */
  cutShort: { changed: string[] } | null;
  /** Files that changed during a turn while no tool of it was writing: in no group, and Undo leaves them. */
  changedByOthers: { turn: number; files: string[] }[];
  /**
   * Files the agent or somebody else changed during a turn, and Atlas cannot tell which: no undo of the turn
   * takes them. Each goes back by its own `id`, passed to `undoAgentWriteNative` as a group's, once the person saw both texts.
   */
  cannotTell: UndoCannotTell[];
}

/** One of the two texts the person decides between. */
export type UndoShownText = { kind: 'text'; text: string } | { kind: 'no-file' | 'too-long' | 'not-text' | 'not-kept' };

export interface UndoCannotTell extends UndoChangedFile {
  /** Another one once either text is another, so a press on what no longer stands finds nothing. */
  id: string;
  turn: number;
  undone: boolean;
  /** What giving it back leaves. */
  before: UndoShownText;
  after: UndoShownText;
}

export interface UndoOutcome {
  restored: string[];
  refused: { id: string; files: { path: string; reason: UndoHeldBack }[] }[];
  changes: UndoConversationChanges;
}

/** The store lives in the installed app; a page without its runtime has no undo to take. */
export function isAgentUndoAvailable(): boolean {
  return typeof window !== 'undefined' && isTauri();
}

const available = isAgentUndoAvailable;

/**
 * Asks the native store and turns its refusal into a coded failure: the store answers
 * `code` or `code: detail`, and only the code reaches a screen.
 */
function ask<T>(command: string, args: Record<string, unknown>): Promise<T> {
  if (!available()) return Promise.reject(codedFailure('no-runtime'));
  return invoke<T>(command, args).catch((error: unknown) => {
    const text = failureDetailOf(error) ?? '';
    const split = text.indexOf(':');
    const code = (split < 0 ? text : text.slice(0, split)).trim();
    throw /^[a-z][a-z0-9-]*$/.test(code)
      ? codedFailure(code, split < 0 ? null : text.slice(split + 1))
      : codedFailure('store-unavailable', text);
  });
}

/**
 * The snapshot a turn starts with; rejects with the reason code when the turn has no undo.
 * `writesThroughApp` says the agent writes through the app's own write commands, as the API-key
 * agent does, so the store counts those writes as the agent's rather than a person's.
 */
export function beginUndoTurnNative(rootPath: string, conversationId: string, writesThroughApp: boolean): Promise<UndoTurnBegun> {
  return ask<UndoTurnBegun>('agent_undo_begin_turn', { rootPath, conversationId, writesThroughApp });
}

/**
 * Whether the store copies every one of `paths` (absolute, or below the vault), so a write of
 * them can be undone. Outside the app, and when the answer cannot be had, nothing is tracked.
 */
export async function isTrackedByUndo(rootPath: string, paths: readonly string[]): Promise<boolean> {
  if (!available() || paths.length === 0) return false;
  try {
    const tracked = await invoke<boolean[]>('agent_undo_tracks', { rootPath, paths });
    return tracked.length === paths.length && tracked.every(Boolean);
  } catch {
    return false;
  }
}

/** Since when a tool of the turn may have written. With `atWork` false none had when the folder began to be read, at `sinceMs`. */
export interface AgentWindow {
  sinceMs: number;
  atWork: boolean;
}

export function closeUndoGroupNative(rootPath: string, conversationId: string, turnId: string, joinLatest: boolean, agent: AgentWindow): Promise<number> {
  return ask<number>('agent_undo_close_group', { rootPath, conversationId, turnId, joinLatest, agentSinceMs: agent.sinceMs, agentAtWork: agent.atWork });
}

export function endUndoTurnNative(rootPath: string, conversationId: string, turnId: string, joinLatest: boolean, agent: AgentWindow): Promise<void> {
  return ask<void>('agent_undo_end_turn', { rootPath, conversationId, turnId, joinLatest, agentSinceMs: agent.sinceMs, agentAtWork: agent.atWork });
}

/** What the conversation's turns changed; null when there is no app runtime. */
export function readUndoChanges(rootPath: string, conversationId: string): Promise<UndoConversationChanges | null> {
  if (!available()) return Promise.resolve(null);
  return invoke<UndoConversationChanges>('agent_undo_changes', { rootPath, conversationId });
}

/**
 * Puts back one write group, or every group of the conversation still standing with `groupId` null.
 * `unsaved` names the documents an editor holds words for: a file a turn made stays under them.
 */
export function undoAgentChanges(rootPath: string, conversationId: string, groupId: string | null, unsaved: readonly string[]): Promise<UndoOutcome> {
  return withinAppWriteWindow(rootPath, () => ask<UndoOutcome>('agent_undo_undo', { rootPath, conversationId, groupId, unsaved }));
}
