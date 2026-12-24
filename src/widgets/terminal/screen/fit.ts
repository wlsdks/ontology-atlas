import { FitAddon } from '@xterm/addon-fit';
import type { Terminal } from '@xterm/xterm';

/** Under this a pane is folding or not laid out yet, and wrapping every line for it would be for nothing. */
const SMALLEST = { cols: 10, rows: 2 };

/** Gives the terminal as many columns and rows as its place holds. */
export function fitter(terminal: Terminal): () => void {
  const addon = new FitAddon();
  terminal.loadAddon(addon);
  return () => {
    const size = addon.proposeDimensions();
    if (size && size.cols >= SMALLEST.cols && size.rows >= SMALLEST.rows) terminal.resize(size.cols, size.rows);
  };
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
