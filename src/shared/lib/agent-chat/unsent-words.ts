import { withoutPictures } from '@/shared/lib/agent-chat/chat-pictures';
import { readStoredText, removeStoredText, storedTextKeys, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

import { holdWords, pictureOf } from '@/shared/lib/navigation/kept-words';

const keyOf = (place: string) => `unsent-words:${place}`;

/** The words the last run of the app left at `place`, unsent; empty when there are none. */
export const unsentWords = (place: string): string => readStoredText(keyOf(place)) ?? '';

/** Every place whose name begins with `start` and where words were left. */
export const unsentPlaces = (start: string): string[] =>
  storedTextKeys().flatMap((key) => (key.startsWith(keyOf(start)) ? [key.slice('unsent-words:'.length)] : []));

/**
 * Keeps what a person wrote at `place` and sent to nobody, on this computer alone, until it is sent or
 * cleared. Quitting asks about it only where it could not be kept whole: a pasted picture ends with Atlas, and its
 * number then belongs to another one.
 */
export function keepUnsentWords(place: string, words: string): void {
  const lasting = withoutPictures(words);
  const isKept = lasting.trim() === '' ? removeStoredText(keyOf(place)) : writeStoredText(keyOf(place), lasting);
  holdWords(place, words.trim() !== '' && !isKept);
  holdWords(pictureOf(place), isKept && lasting !== words);
}
