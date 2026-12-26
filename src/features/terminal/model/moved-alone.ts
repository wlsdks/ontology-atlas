import type { Terminal } from '@xterm/xterm';

/** A program answers a key, a focus or a new size well within this. */
const ANSWERS_WITHIN_MS = 1000;

/**
 * Hears of each change of the screen's first `rows()` rows that no key, focus or new size asked for:
 * the program went on by itself. The answer stops it. O(those rows) for each write.
 */
export function onMovedAlone(library: Pick<Terminal, 'buffer' | 'onData' | 'onResize' | 'onWriteParsed'>, rows: () => number, listener: () => void, now: () => number = () => performance.now()): () => void {
  const read = () => {
    const { active } = library.buffer;
    const count = rows();
    return { count, text: Array.from({ length: count }, (_, at) => active.getLine(active.baseY + at)?.translateToString(true) ?? '').join('\n') };
  };
  let seen = read();
  let askedAt = -Infinity;
  const ask = () => {
    askedAt = now();
  };
  const parts = [
    library.onData(ask),
    library.onResize(ask),
    library.onWriteParsed(() => {
      const before = seen;
      seen = read();
      if (seen.count === before.count && seen.text !== before.text && now() - askedAt > ANSWERS_WITHIN_MS) listener();
    }),
  ];
  return () => parts.forEach((part) => part.dispose());
}
