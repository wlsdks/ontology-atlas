import { useCallback, useEffect, useRef, useState } from 'react';

import { documentsWithUnsavedText } from '@/entities/docs-vault';
import {
  announceUndoChanges,
  readUndoChanges,
  subscribeToUndoChanges,
  undoAgentChanges,
  type UndoConversationChanges,
  type UndoOutcome,
} from '@/shared/lib/agent-undo';
import { failureCodeOf, failureDetailOf } from '@/shared/lib/failures/failure-code';

import { undoGroups, type GroupsUndone } from './undo-groups';
import { undoFailure, type UndoFailure } from './undo-reason';

export interface ConversationChangesState {
  changes: UndoConversationChanges | null;
  /** The last read of them failed, so nobody knows what can be taken back. */
  isUnread: boolean;
  /** The request being undone, by its first group's id; `all` for the whole conversation. */
  undoing: string | null;
  refused: UndoOutcome['refused'];
  /** Files of which the last press put nothing back, as the list had changed since it was drawn. */
  outdated: readonly string[];
  failure: UndoFailure | null;
  /** Undoes one request's groups, listed oldest first; null undoes every request that can go back. */
  undo: (groups: readonly string[] | null) => Promise<void>;
  /** Takes away the words the last undo left. */
  dismiss: () => void;
}

interface ShownChanges {
  /** The folder and conversation these answers belong to. */
  key: string | null;
  changes: UndoConversationChanges | null;
  isUnread: boolean;
  undoing: string | null;
  refused: UndoOutcome['refused'];
  outdated: readonly string[];
  failure: UndoFailure | null;
}

const NOTHING_SHOWN: ShownChanges = { key: null, changes: null, isUnread: false, undoing: null, refused: [], outdated: [], failure: null };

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
        .then((changes) => { if (!cancelled) change(key, { changes, isUnread: false }); })
        .catch(() => { if (!cancelled) change(key, { changes: null, isUnread: true }); });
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
  const undo = useCallback(async (groups: readonly string[] | null) => {
    if (!rootPath || !conversationId || !key) return;
    change(key, { undoing: groups?.[0] ?? 'all', refused: [], outdated: [], failure: null });
    const outcome = groups === null ? await undoAll(rootPath, conversationId) : await undoGroups(rootPath, conversationId, groups);
    change(key, {
      ...(outcome.changes ? { changes: outcome.changes, isUnread: false } : {}),
      refused: outcome.refused,
      outdated: pathsOf(listed, outcome.outdated),
      failure: outcome.error ? undoFailure(failureCodeOf(outcome.error.thrown), failureDetailOf(outcome.error.thrown)) : null,
      undoing: null,
    });
    // An undo that stopped may still have put some writes back, so every list reads again.
    announceUndoChanges(conversationId);
  }, [change, conversationId, key, listed, rootPath]);
  const dismiss = useCallback(() => {
    if (key) change(key, { refused: [], outdated: [], failure: null });
  }, [change, key]);

  return { changes: listed, isUnread: current.isUnread, undoing: current.undoing, refused: current.refused, outdated: current.outdated, failure: current.failure, undo, dismiss };
}

/** The files that these ids stood for in the list the person saw. */
function pathsOf(seen: UndoConversationChanges | null, ids: readonly string[]): string[] {
  if (seen === null || ids.length === 0) return [];
  const paths = [...seen.groups.map(({ id, files }) => ({ id, of: files.map(({ path }) => path) })), ...seen.cannotTell.map(({ id, path }) => ({ id, of: [path] }))];
  return [...new Set(paths.filter(({ id }) => ids.includes(id)).flatMap(({ of }) => of))];
}

async function undoAll(rootPath: string, conversationId: string): Promise<GroupsUndone> {
  try {
    const outcome = await undoAgentChanges(rootPath, conversationId, null, documentsWithUnsavedText(rootPath));
    return { changes: outcome.changes, refused: outcome.refused, outdated: [], error: null };
  } catch (thrown) {
    return { changes: null, refused: [], outdated: [], error: { thrown } };
  }
}
