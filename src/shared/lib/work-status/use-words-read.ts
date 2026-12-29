import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

/**
 * On by default (owner decision of 2026-12-29): for the one session a person opens, Atlas reads their
 * latest request and the agent's closing words after it, masked, into memory only. Off, no ask names a
 * session, and Rust reads neither without one.
 */
const WORDS_READ_KEY = 'atlas.workStatus.wordsRead';
const DEFAULT_WORDS_READ = true;

export const wordsRead = onOffPreference(WORDS_READ_KEY, DEFAULT_WORDS_READ);

export function writeWordsRead(value: boolean): void {
  wordsRead.write(value);
}

export function useWordsReadEnabled(): boolean {
  return wordsRead.use();
}
