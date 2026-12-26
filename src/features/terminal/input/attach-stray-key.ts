import type { IDisposable, Terminal } from '@xterm/xterm';

import type { StrayKey } from '@/shared/lib/keyboard/stray-key';

import { openedParts } from './opened-parts';

/**
 * Keeps a key that was meant for what had the keyboard before from the program: at a question of Claude Code a second
 * Enter would answer it. Attached first, so that no other rule sends it. Command with a key is the app's, and whoever
 * presses the terminal itself types in it at once.
 */
export function attachStrayKey(terminal: Terminal, strayKey: StrayKey): IDisposable {
  const { root, textarea } = openedParts(terminal);
  function onKeyDown(event: KeyboardEvent) {
    if (event.target !== textarea || event.metaKey || !strayKey.takes(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  const onMouseDown = () => strayKey.keyboardMoves({ isOnPurpose: true });
  root.addEventListener('keydown', onKeyDown, true);
  root.addEventListener('mousedown', onMouseDown, true);
  return {
    dispose() {
      root.removeEventListener('keydown', onKeyDown, true);
      root.removeEventListener('mousedown', onMouseDown, true);
    },
  };
}
