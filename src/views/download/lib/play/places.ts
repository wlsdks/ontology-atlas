import type { Chapters } from './chapters';
import type { Form, Places } from './moments';

export type Measured = Readonly<Record<Form, Places>> & { readonly chapters: Chapters };
const FILES: Readonly<Record<'ko' | 'en', () => Promise<{ default: unknown }>>> = {
  ko: () => import('./places.ko.json'),
  en: () => import('./places.en.json'),
};

/** Korean visitors see the app in Korean, everyone else in English. */
export const pictureLocale = (locale: string): 'ko' | 'en' => (locale === 'ko' ? 'ko' : 'en');

/** What `pnpm gateway:capture` measured on the app as it took the pictures; fetched with the page's code, which alone needs it. */
export const loadPlaces = async (locale: string): Promise<Measured> => (await FILES[pictureLocale(locale)]()).default as Measured;
