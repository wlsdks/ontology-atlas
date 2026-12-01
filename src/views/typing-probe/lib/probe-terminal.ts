import { Unicode11Addon } from '@xterm/addon-unicode11';
import { Terminal } from '@xterm/xterm';

/** History kept per terminal, budget 7 of the core architecture. */
export const SCROLLBACK_LINES = 1000;

/** A terminal with the Unicode 11 width add-on switched on, the way the pane would build it. */
export function createProbeTerminal(size: { cols: number; rows: number }): Terminal {
  const terminal = new Terminal({
    allowProposedApi: true,
    cols: size.cols,
    rows: size.rows,
    scrollback: SCROLLBACK_LINES,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 13,
    macOptionClickForcesSelection: true,
  });
  terminal.loadAddon(new Unicode11Addon());
  terminal.unicode.activeVersion = '11';
  return terminal;
}

/** Writes `text` and resolves once the terminal has parsed it. */
export function writeAndWait(terminal: Terminal, text: string): Promise<void> {
  return new Promise((resolve) => terminal.write(text, resolve));
}

const WRITE_CHUNK_CHARS = 64 * 1024;

/** Writes a long text in chunks, each acknowledged from the write callback before the next. */
export async function writeInChunks(terminal: Terminal, text: string): Promise<void> {
  for (let start = 0; start < text.length; start += WRITE_CHUNK_CHARS) {
    await writeAndWait(terminal, text.slice(start, start + WRITE_CHUNK_CHARS));
  }
}
