import { pictureLocale } from '../play/places';
import en from './places.en.json';
import ko from './places.ko.json';
import type { MeasuredScenes } from './scenes';

const MEASURED = { en, ko } as unknown as Readonly<Record<'en' | 'ko', MeasuredScenes>>;

/** What `pnpm gateway:capture -- --only=core` measured on the app as it took the pictures. */
export const measuredScenes = (locale: string): MeasuredScenes => MEASURED[pictureLocale(locale)];
