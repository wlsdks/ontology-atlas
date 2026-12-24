import { useEffect, useEffectEvent, useRef } from 'react';

import { readEditorDraft } from '@/entities/docs-vault';
import { carryEditor, takeBackEditor, type CarriedWords } from '../lib/editor/editor-place';

/**
 * Follows the shown document to the name another program gave its file, with the words being typed in it.
 * It waits while the app itself moves the file, and calls `onCannotFollow` when the words find no room
 * under the new name: they then stay in the open editor.
 */
export function useFollowMovedDocument({ vaultScope, shown, movedTo, isAppMoving = false, follow, onCannotFollow }: {
  vaultScope: string;
  shown: string | null;
  movedTo: string | null;
  isAppMoving?: boolean;
  follow: (from: string, to: string) => void;
  onCannotFollow: () => void;
}): void {
  /** What went ahead to an address that is not on screen yet. */
  const ahead = useRef<CarriedWords | null>(null);
  const start = useEffectEvent((from: string, to: string) => {
    if (ahead.current) takeBackEditor(vaultScope, ahead.current);
    ahead.current = carryEditor(vaultScope, from, to);
    if (ahead.current) follow(from, to);
    else onCannotFollow();
  });
  const settle = useEffectEvent(() => {
    const carried = ahead.current;
    ahead.current = null;
    if (!carried) return;
    if (shown === carried.from) {
      // The new name was gone again before its address came.
      takeBackEditor(vaultScope, carried);
      follow(carried.to, carried.from);
    } else {
      // The editor of the old name has just let go: its caret, and what was typed while the address changed.
      if (readEditorDraft(vaultScope, carried.from)) takeBackEditor(vaultScope, carried);
      carryEditor(vaultScope, carried.from, carried.to);
    }
  });
  useEffect(() => {
    if (shown === null || movedTo === null) settle();
    else if (!isAppMoving) start(shown, movedTo);
  }, [isAppMoving, movedTo, shown]);
}
