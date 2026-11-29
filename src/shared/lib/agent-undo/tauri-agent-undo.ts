import { invoke, isTauri } from '@tauri-apps/api/core';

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

export interface UndoChangedFile {
  path: string;
  change: UndoFileChange;
  /** The file no longer holds what the turn left, so its group is not put back. */
  editedSince: boolean;
}

/** The files one write changed together; Undo puts all of them back or none. */
export interface UndoChangedGroup {
  id: string;
  turn: number;
  undone: boolean;
  files: UndoChangedFile[];
}

export interface UndoConversationChanges {
  conversationId: string;
  /** Oldest first. */
  groups: UndoChangedGroup[];
}

export interface UndoOutcome {
  restored: string[];
  refused: { id: string; edited: string[] }[];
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

/** The snapshot a turn starts with; rejects with the reason code when the turn has no undo. */
export function beginUndoTurnNative(rootPath: string, conversationId: string): Promise<UndoTurnBegun> {
  return ask<UndoTurnBegun>('agent_undo_begin_turn', { rootPath, conversationId });
}

export function closeUndoGroupNative(rootPath: string, conversationId: string, turnId: string, joinLatest: boolean): Promise<number> {
  return ask<number>('agent_undo_close_group', { rootPath, conversationId, turnId, joinLatest });
}

export function endUndoTurnNative(rootPath: string, conversationId: string, turnId: string, joinLatest: boolean): Promise<void> {
  return ask<void>('agent_undo_end_turn', { rootPath, conversationId, turnId, joinLatest });
}

/** What the conversation's turns changed; null when there is no app runtime. */
export function readUndoChanges(rootPath: string, conversationId: string): Promise<UndoConversationChanges | null> {
  if (!available()) return Promise.resolve(null);
  return invoke<UndoConversationChanges>('agent_undo_changes', { rootPath, conversationId });
}

/** Puts back one write group, or every group of the conversation still standing with `groupId` null. */
export function undoAgentChanges(rootPath: string, conversationId: string, groupId: string | null): Promise<UndoOutcome> {
  return ask<UndoOutcome>('agent_undo_undo', { rootPath, conversationId, groupId });
}
