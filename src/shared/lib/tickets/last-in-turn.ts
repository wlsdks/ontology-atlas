/** Runs one read at a time. Of those that wait only the one asked last goes on; each it takes the place of throws. */
export function createLastInTurn() {
  let isRunning = false;
  let waiting: { go: () => void; giveWay: () => void } | null = null;
  return async function inTurn<Answer>(read: () => Promise<Answer>): Promise<Answer> {
    if (isRunning) {
      await new Promise<void>((go, refuse) => {
        waiting?.giveWay();
        waiting = { go, giveWay: () => refuse(new Error('superseded')) };
      });
    }
    isRunning = true;
    try {
      return await read();
    } finally {
      // The one that waits has the turn from here on, so nothing asked in between goes before it.
      if (waiting) waiting.go();
      else isRunning = false;
      waiting = null;
    }
  };
}
