import { clearKeptWords, holdWords } from './kept-words';

/**
 * React-free, so `vitest.setup.ts` can clear it without pulling React into every test's setup.
 * Tab-lifetime, not `sessionStorage`: a previous run's value would draw before the folder was
 * verified.
 */
const memory = new Map<string, unknown>();

export function readArrivalMemory<T>(key: string): T | undefined {
  return memory.has(key) ? (memory.get(key) as T) : undefined;
}

/** `typed` says the value now holds words a person wrote, which end with the app: quitting asks about them. */
export function writeArrivalMemory<T>(key: string, value: T, typed = false): void {
  memory.set(key, value);
  holdWords(key, typed);
}

/** Test-only: forgets everything, so one case cannot seed the next. */
export function clearArrivalMemory(): void {
  memory.clear();
  clearKeptWords();
}
