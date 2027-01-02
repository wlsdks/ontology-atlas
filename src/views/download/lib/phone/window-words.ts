import { pictureLocale } from '../play/places';
import en from './window-words.en.json';
import ko from './window-words.ko.json';

export type WindowWords = typeof en;
const WORDS: Readonly<Record<'ko' | 'en', WindowWords>> = { ko, en };

/** What the phone's window of the app says: the app speaks Korean and English, as in the pictures of it. */
export const windowWords = (locale: string): { lang: 'ko' | 'en'; words: WindowWords } => {
  const lang = pictureLocale(locale);
  return { lang, words: WORDS[lang] };
};
