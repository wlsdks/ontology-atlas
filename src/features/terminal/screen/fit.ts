import { FitAddon } from '@xterm/addon-fit';
import type { IMarker, Terminal } from '@xterm/xterm';

import { terminalTextSize } from '@/shared/lib/preferences/terminal-preferences';
import { afterPaint } from '@/shared/lib/scheduling/after-paint';

/** Under this a pane is folding or not laid out yet, and wrapping every line for it would be for nothing. */
const SMALLEST = { cols: 10, rows: 2 };

const USUAL_SIZE = { cols: 100, rows: 30 };
/** Wider than a letter of any font offered, over its size, and room for the insets: a count too low costs nothing. */
const LETTER_SHARE = 0.65;
const INSETS_PX = 40;

/**
 * The size for a shell started before its terminal is drawn in a place `widthPx` wide. A line written for more
 * columns than the place holds wraps, and zsh's first one leaves its `%` standing over the prompt.
 */
export function sizeBeforeDrawn(widthPx: number): { cols: number; rows: number } {
  const cols = Math.floor((widthPx - INSETS_PX) / (terminalTextSize.read() * LETTER_SHARE));
  return cols < SMALLEST.cols ? USUAL_SIZE : { ...USUAL_SIZE, cols: Math.min(cols, USUAL_SIZE.cols) };
}

/** Gives the terminal as many columns and rows as its place holds, with the line a person scrolled up to still on top. */
export function fitter(terminal: Terminal): () => void {
  const addon = new FitAddon();
  terminal.loadAddon(addon);
  /** The line on top while the place waits to be taken again; null at the end, where it follows the output. */
  let top: IMarker | null = null;
  let isWaiting = false;
  let isClosed = false;
  terminal.loadAddon({ activate() {}, dispose: () => { isClosed = true; } });

  /**
   * The library keeps the scroll place in pixels and scrolls on from there, so rows of a new height leave it
   * at another line, and the next turn of the wheel would jump. It learns the height in its next frame; one
   * step then makes it read its own place, and the second goes to the line.
   */
  function takePlaceAgain() {
    isWaiting = false;
    if (isClosed) return;
    const { baseY, viewportY } = terminal.buffer.active;
    const line = top && !top.isDisposed ? top.line : viewportY;
    top?.dispose();
    top = null;
    if (baseY === 0) return;
    terminal.scrollLines(-1);
    terminal.scrollToLine(line);
  }

  return () => {
    const size = addon.proposeDimensions();
    // A place that is not laid out has no size, or one that is not a number.
    if (!size || !(size.cols >= SMALLEST.cols && size.rows >= SMALLEST.rows)) return;
    top ??= markTopLine(terminal);
    if (size.cols !== terminal.cols || size.rows !== terminal.rows) terminal.resize(size.cols, size.rows);
    if (!isWaiting) afterPaint(takePlaceAgain);
    isWaiting = true;
  };
}

/** The first row of the line on top, which stays when lines wrap anew; null when the end is shown. */
function markTopLine(terminal: Terminal): IMarker | null {
  const { viewportY, baseY, cursorY } = terminal.buffer.active;
  if (viewportY === baseY) return null;
  let top = viewportY;
  while (top > 0 && terminal.buffer.active.getLine(top)?.isWrapped) top -= 1;
  return terminal.registerMarker(top - baseY - cursorY);
}

/** Calls `onChange` each time the window moves to a screen of another density; the answer stops it. */
export function watchPixelDensity(onChange: () => void): () => void {
  let query: MediaQueryList;
  function answer() {
    listen();
    onChange();
  }
  function listen() {
    query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener('change', answer, { once: true });
  }
  listen();
  return () => query.removeEventListener('change', answer);
}
