/**
 * Which words a person typed live only in memory: they survive leaving a screen, so no move asks about
 * them, and end with the app, so quitting does. One entry per place that keeps such words, by its key.
 * Generated text does not belong here. React-free, like the arrival memory that reports to it.
 */
const places = new Set<string>();
const listeners = new Set<() => void>();

/** Says whether the place `key` names holds typed words now. */
export function holdWords(key: string, holds: boolean): void {
  if (places.has(key) === holds) return;
  if (holds) places.add(key);
  else places.delete(key);
  for (const listener of [...listeners]) listener();
}

export function holdsKeptWords(): boolean {
  return places.size > 0;
}

const PICTURE = ':picture';
/** The key of a pasted picture at `place`, whose words outlive the app and it does not. */
export const pictureOf = (place: string): string => `${place}${PICTURE}`;

/** Whether pasted pictures are all that would be lost. */
export function holdsPicturesOnly(): boolean {
  return places.size > 0 && [...places].every((key) => key.endsWith(PICTURE));
}

export function subscribeKeptWords(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Test-only: forgets every place, so one case cannot seed the next. */
export function clearKeptWords(): void {
  for (const key of [...places]) holdWords(key, false);
}
