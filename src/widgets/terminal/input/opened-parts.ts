import type { Terminal } from '@xterm/xterm';

/** The library's own elements, which exist once the terminal is open. */
export function openedParts(terminal: Terminal): { root: HTMLElement; textarea: HTMLTextAreaElement; screen: HTMLElement } {
  const { element: root, textarea } = terminal;
  const screen = root?.querySelector<HTMLElement>('.xterm-screen');
  if (!root || !textarea || !screen) throw new Error('Open the terminal before attaching its input rules.');
  return { root, textarea, screen };
}
