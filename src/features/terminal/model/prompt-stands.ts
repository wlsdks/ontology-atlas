import type { IDisposable, Terminal } from '@xterm/xterm';

import { afterRest, deadline, pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** A prompt is written in several pieces, some of them after a moment. */
const QUIET_MS = 120;
/** A prompt that leaves the cursor at the line's start is never seen. */
const LATEST_MS = 5000;

/** Between two questions to the system. */
const ASK_AGAIN_MS = 60;
/** So long a shell may start, or a startup file ask something, before a line that waits is given up. */
const AWAITED_WITHIN_MS = 10_000;

type Watched = Pick<Terminal, 'buffer' | 'onWriteParsed'>;

/** Tells `listener` once that a program wrote up to its cursor and then nothing more, as a shell at its prompt does; `false` where none was seen in time. */
export function whenPromptStands(terminal: Watched, listener: (isSeen: boolean) => void): IDisposable {
  let cancelQuiet: CancelDelay | undefined;
  const done = (isSeen: boolean) => {
    dispose();
    listener(isSeen);
  };
  const look = () => {
    cancelQuiet?.();
    if (terminal.buffer.active.cursorX > 0) cancelQuiet = afterRest(() => done(true), QUIET_MS);
  };
  const written = terminal.onWriteParsed(look);
  const cancelLatest = deadline(() => done(false), LATEST_MS);
  function dispose() {
    cancelQuiet?.();
    cancelLatest();
    written.dispose();
  }
  look();
  return { dispose };
}

/**
 * Tells `listener` once that a line typed now is a command of the shell, or that it was not so in time. `awaitsLine` asks
 * the system, as a question of a startup file looks like a prompt; where the system does not say (`null`) the look decides.
 */
export function whenLineAwaited(terminal: Watched, awaitsLine: () => Promise<boolean | null>, listener: (isAwaited: boolean) => void): IDisposable {
  let isOver = false;
  let cancelNext: CancelDelay | undefined;
  let look: IDisposable | undefined;
  const cancelLatest = deadline(() => done(false), AWAITED_WITHIN_MS);
  function dispose() {
    isOver = true;
    cancelNext?.();
    cancelLatest();
    look?.dispose();
  }
  function done(isAwaited: boolean) {
    if (isOver) return;
    dispose();
    listener(isAwaited);
  }
  async function ask() {
    const awaits = await awaitsLine().catch(() => false);
    if (isOver) return;
    if (awaits === null) look = whenPromptStands(terminal, done);
    else if (awaits) done(true);
    else cancelNext = pollAgain(() => void ask(), ASK_AGAIN_MS);
  }
  void ask();
  return { dispose };
}
