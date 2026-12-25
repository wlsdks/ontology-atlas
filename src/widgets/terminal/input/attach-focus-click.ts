import type { IDisposable, Terminal } from '@xterm/xterm';

import { isFocusOnlyPress } from './focus-click';
import { openedParts } from './opened-parts';

/** The library's own rule for a press that forces a selection instead of reporting. */
function forcesSelection(terminal: Terminal, event: MouseEvent): boolean {
  if (navigator.userAgent.includes('Mac')) return event.altKey && Boolean(terminal.options.macOptionClickForcesSelection);
  return event.shiftKey;
}

/**
 * The click that gives the terminal focus sends no mouse report, through `isFocusOnlyPress`. The library
 * reports the press from the root's `mousedown` and the release only for a press it saw, so taking the
 * press first in the capture phase, and focusing the terminal here, silences both.
 */
export function attachFocusClick(terminal: Terminal): IDisposable {
  const { root, textarea } = openedParts(terminal);
  function onMouseDown(event: MouseEvent) {
    const press = {
      terminalFocused: document.hasFocus() && document.activeElement === textarea,
      mouseTracking: terminal.modes.mouseTrackingMode !== 'none',
      forcesSelection: forcesSelection(terminal, event),
    };
    if (!isFocusOnlyPress(press)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    terminal.focus();
  }
  root.addEventListener('mousedown', onMouseDown, true);
  return { dispose: () => root.removeEventListener('mousedown', onMouseDown, true) };
}
