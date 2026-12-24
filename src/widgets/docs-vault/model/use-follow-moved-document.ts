import { useEffect, useEffectEvent, useRef } from 'react';

import { carryEditor } from '../lib/editor/editor-place';

/**
 * Follows the shown document to the name another program gave its file, with the words being typed in it.
 * `follow` opens the new address, or answers false when the app is moving the file itself.
 */
export function useFollowMovedDocument({ vaultScope, shown, movedTo, follow }: {
  vaultScope: string;
  shown: string | null;
  movedTo: string | null;
  follow: (from: string, to: string) => boolean;
}): void {
  const carried = useRef<{ from: string; to: string } | null>(null);
  const start = useEffectEvent((from: string, to: string) => {
    if (!follow(from, to)) return;
    carryEditor(vaultScope, from, to);
    carried.current = { from, to };
  });
  const arrive = useEffectEvent(() => {
    const move = carried.current;
    if (!move || move.to !== shown) return;
    carried.current = null;
    // The editor of the old name has just let go, with what was typed while the address changed.
    carryEditor(vaultScope, move.from, move.to);
  });
  useEffect(() => {
    if (shown !== null && movedTo !== null) start(shown, movedTo);
    else arrive();
  }, [movedTo, shown]);
}
