import type { Box } from '../play/moments';
import { pictureLocale } from '../play/places';
import en from './screens.en.json';
import ko from './screens.ko.json';

/** The screens of the app a phone's Overview explains it with, at a phone's width. */

export const PHONE_PICTURES = ['git-changed', 'git-asked', 'git-back', 'git-said', 'git-again', 'git-list', 'wiki', 'review'] as const;
export type PhonePicture = (typeof PHONE_PICTURES)[number];

/** One picture as the capture measured it; lengths are the page's pixels. */
export interface MeasuredScreen {
  readonly size: readonly [width: number, height: number];
  /** The colour it stands on in the app. */
  readonly ground: string;
  /** Where the buttons stand that the page lets a finger press. */
  readonly presses: Readonly<Record<string, Box>>;
}

const MEASURED = { en, ko } as unknown as Readonly<Record<'en' | 'ko', Readonly<Record<PhonePicture, MeasuredScreen>>>>;

export const screenOf = (name: PhonePicture, locale: string): MeasuredScreen & { file: string } => {
  const shown = pictureLocale(locale);
  return { ...MEASURED[shown][name], file: `/gateway/phone/${name}.${shown}.webp` };
};
