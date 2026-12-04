/**
 * Where a read-the-sources turn stands, for the one line the stage shows while it runs: still
 * reading what it was sent, done reading and writing the first document, or counting what it wrote.
 */
export type ReadingStep = 'reading' | 'allRead' | 'written';

export function readingStep({ sent, read, written }: { sent: number; read: number; written: number }): ReadingStep {
  if (written > 0) return 'written';
  return sent > 0 && read >= sent ? 'allRead' : 'reading';
}

/** Whether a press leaves sources waiting: only then does the page say how many it reads first. */
export function readsFewerThanWait(sent: number, waiting: number): boolean {
  return sent > 0 && sent < waiting;
}

/** Long enough for an agent composing dozens of documents in one answer, which sends nothing meanwhile. */
export const ORGANIZATION_TURN_SILENCE_MS = 6 * 60_000;
