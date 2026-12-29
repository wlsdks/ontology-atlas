import type { TerminalLink } from '@/shared/lib/terminal-host/terminal-link';

const encoder = new TextEncoder();

/** A program for tests: it says what it is told to and keeps what reaches it. */
export function scriptedLink(drawnFor = { cols: 100, rows: 30 }) {
  const heard = { typed: '', sizes: [] as string[], drawnBytes: 0, stops: 0, awaitsLine: true };
  let onBytes: ((bytes: Uint8Array) => void) | null = null;
  const link: TerminalLink = {
    write: async (text) => void (heard.typed += text),
    awaitsLine: async () => heard.awaitsLine,
    resize: (cols, rows) => void heard.sizes.push(`${cols}x${rows}`),
    drawn: (bytes) => void (heard.drawnBytes += bytes),
    listen(onSize, listener) {
      onSize(drawnFor.cols, drawnFor.rows);
      onBytes = listener;
      return () => {
        heard.stops += 1;
        onBytes = null;
      };
    },
  };
  return {
    link,
    heard,
    say: (text: string) => onBytes?.(encoder.encode(text)),
    end: () => onBytes?.(new Uint8Array()),
    isListened: () => onBytes !== null,
  };
}
