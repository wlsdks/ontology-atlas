import { readStoredText, removeStoredText, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

import { holdWords } from './kept-words';

const keyOf = (place: string) => `unsent-words:${place}`;

/** The words the last run of the app left at `place`, unsent; empty when there are none. */
export const unsentWords = (place: string): string => readStoredText(keyOf(place)) ?? '';

/**
 * Keeps what a person wrote at `place` and sent to nobody, on this computer alone, until it is sent or
 * cleared. Quitting asks about it only where it could not be kept.
 */
export function keepUnsentWords(place: string, words: string): void {
  const isKept = words.trim() === '' ? removeStoredText(keyOf(place)) : writeStoredText(keyOf(place), words);
  holdWords(place, !isKept && words.trim() !== '');
}
