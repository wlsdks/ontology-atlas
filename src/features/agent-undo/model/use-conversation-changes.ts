import { useCallback, useEffect, useRef, useState } from 'react';

import {
  announceUndoChanges,
  readUndoChanges,
  subscribeToUndoChanges,
  undoAgentChanges,
  type UndoConversationChanges,
  type UndoOutcome,
} from '@/shared/lib/agent-undo';
import { failureCodeOf, failureDetailOf } from '@/shared/lib/failures/failure-code';

import { heldByEditor } from './held-by-editor';
import { undoFailure, type UndoFailure } from './undo-reason';

export interface ConversationChangesState {
  changes: UndoConversationChanges | null;
  /** The group being undone, `all` for the whole conversation. */
  undoing: string | null;
  refused: UndoOutcome['refused'];
  failure: UndoFailure | null;
  undo: (groupId: string | null) => Promise<void>;
}

interface ShownChanges {
  /** The folder and conversation these answers belong to. */
  key: string | null;
  changes: UndoConversationChanges | null;
  undoing: string | null;
  refused: UndoOutcome['refused'];
  failure: UndoFailure | null;
}

const NOTHING_SHOWN: ShownChanges = { key: null, changes: null, undoing: null, refused: [], failure: null };

/**
 * What one conversation's turns changed, read when the panel shows it and again whenever a turn of
 * it ends or an undo runs. An answer for a conversation no longer shown is never shown.
 */
export function useConversationChanges(rootPath: string | null, conversationId: string | null): ConversationChangesState {
  const key = rootPath && conversationId ? `${rootPath}\n${conversationId}` : null;
  const [shown, setShown] = useState<ShownChanges>(NOTHING_SHOWN);
  const keyRef = useRef(key);
  useEffect(() => {
    keyRef.current = key;
  }, [key]);
  const change = useCallback((forKey: string, next: Partial<ShownChanges>) => {
    if (keyRef.current !== forKey) return;
    setShown((current) => ({ ...(current.key === forKey ? current : { ...NOTHING_SHOWN, key: forKey }), ...next }));
  }, []);

  useEffect(() => {
    if (!rootPath || !conversationId || !key) return;
    let cancelled = false;
    const read = () => {
      void readUndoChanges(rootPath, conversationId)
        .then((changes) => { if (!cancelled) change(key, { changes }); })
        .catch(() => { if (!cancelled) change(key, { changes: null }); });
    };
    read();
    const unsubscribe = subscribeToUndoChanges((moved) => { if (moved === conversationId) read(); });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [change, conversationId, key, rootPath]);

  const current = shown.key === key ? shown : NOTHING_SHOWN;
  const listed = current.changes;
  const undo = useCallback(async (groupId: string | null) => {
    if (!rootPath || !conversationId || !key) return;
    const held = heldByEditor(rootPath, listed, groupId);
    if (held.length > 0) {
      change(key, { refused: held, failure: null });
      return;
    }
    change(key, { undoing: groupId ?? 'all', failure: null });
    try {
      const outcome = await undoAgentChanges(rootPath, conversationId, groupId);
      change(key, { changes: outcome.changes, refused: outcome.refused, undoing: null });
      announceUndoChanges(conversationId);
    } catch (error) {
      change(key, { failure: undoFailure(failureCodeOf(error), failureDetailOf(error)), undoing: null });
      // It may have stopped after some writes were back, so the list is read again.
      announceUndoChanges(conversationId);
    }
  }, [change, conversationId, key, listed, rootPath]);

  return { changes: listed, undoing: current.undoing, refused: current.refused, failure: current.failure, undo };
}
