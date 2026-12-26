import type { IDisposable, Terminal } from '@xterm/xterm';

/** Marks the terminal while a person is scrolled back, which is when `ui/terminal.css` shows the scrollbar. */
export function markScrolledBack(terminal: Terminal): IDisposable {
  return terminal.onRender(() => {
    const { viewportY, baseY } = terminal.buffer.active;
    terminal.element?.toggleAttribute('data-scrolled-back', viewportY < baseY);
  });
}
