import { isTauri } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';

import type { ConversationHeld } from '@/shared/contract/conversations';

import { lookBack } from './conversation-calls';
import { windowLabel } from './start-input';

const NONE: readonly ConversationHeld[] = [];

/**
 * The agents of this folder that went on in the app while the page was loaded again, once no folder
 * is still opening. `vaultRoot` is null where none opened, and every one that went on is ended.
 */
export function useLeftBehind(vaultRoot: string | null, isOpening: boolean): readonly ConversationHeld[] {
  const [left, setLeft] = useState(NONE);
  useEffect(() => {
    if (isOpening || !isTauri()) return;
    let isCurrent = true;
    void lookBack(windowLabel(), vaultRoot).then((looked) => {
      if (isCurrent && looked.kind === 'told') setLeft(looked.left);
    });
    return () => {
      isCurrent = false;
      setLeft(NONE);
    };
  }, [isOpening, vaultRoot]);
  return left;
}
