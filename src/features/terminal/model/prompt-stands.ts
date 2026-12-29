import type { IDisposable, Terminal } from '@xterm/xterm';

import { afterRest, deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** A prompt is written in several pieces, some of them after a moment. */
const QUIET_MS = 120;
/** A prompt that leaves the cursor at the line's start is never seen. */
const LATEST_MS = 5000;

/** Tells `listener` once that a program wrote up to its cursor and then nothing more, as a shell at its prompt does. */
export function whenPromptStands(terminal: Pick<Terminal, 'buffer' | 'onWriteParsed'>, listener: () => void): IDisposable {
  let cancelQuiet: CancelDelay | undefined;
  const done = () => {
    dispose();
    listener();
  };
  const look = () => {
    cancelQuiet?.();
    if (terminal.buffer.active.cursorX > 0) cancelQuiet = afterRest(done, QUIET_MS);
  };
  const written = terminal.onWriteParsed(look);
  const cancelLatest = deadline(done, LATEST_MS);
  function dispose() {
    cancelQuiet?.();
    cancelLatest();
    written.dispose();
  }
  look();
  return { dispose };
}
