import type { StoreExample } from '../lib/store-example/store-example';
import storeEn from './store-example/en.json';
import storeKo from './store-example/ko.json';

/**
 * Captured once per locale (`public/gateway/<file>.<locale>.webp`), or a visitor sees the app in a
 * language it will not speak to them. `scripts/download/capture-gateway-screens.mjs` shoots both, and the
 * contract `tests/contract/brand/gateway-screen-assets.contract.test.ts` checks they are not one file twice.
 * These are the READMEs' pictures; the Overview's own are `STORE_PICTURES`.
 */
export const GATEWAY_SCREEN_LOCALES = ['ko', 'en'] as const;

function shotLocale(locale: string, shot: readonly string[]): string {
  return shot.includes(locale) ? locale : 'en';
}

export type GatewayScreenLocale = (typeof GATEWAY_SCREEN_LOCALES)[number];

/** The locale whose captures a page in `locale` shows. */
export function gatewayScreenLocale(locale: string): GatewayScreenLocale {
  return shotLocale(locale, GATEWAY_SCREEN_LOCALES) as GatewayScreenLocale;
}

/**
 * Device pixels per CSS pixel of each store picture (`PICTURE_RATIO` in
 * `scripts/download/gateway-capture/store-screens.mjs`).
 */
export const STORE_PICTURE_RATIO = 2.5;

/**
 * The Overview's pictures of its example store (`pnpm gateway:capture -- --only=store`), in CSS
 * pixels, held at `STORE_PICTURE_RATIO`: the resting map with the commit's features marked, the
 * same map before that commit, and one marked feature open.
 */
export const STORE_PICTURES = {
  map: { file: 'store-map', width: 698, height: 262 },
  mapBefore: { file: 'store-map-before', width: 698, height: 262 },
  concept: { file: 'store-concept', width: 672, height: 378 },
} as const satisfies Record<string, { file: string; width: number; height: number }>;
export type StorePicture = keyof typeof STORE_PICTURES;

export function storePictureSrc(picture: StorePicture, locale: string): string {
  return `/gateway/${STORE_PICTURES[picture].file}.${gatewayScreenLocale(locale)}.webp`;
}

/** The example's facts, written by the same run as its pictures, so a name here is a name on the map. */
const STORE_EXAMPLES: Record<GatewayScreenLocale, StoreExample> = { en: storeEn, ko: storeKo };

export function storeExample(locale: string): StoreExample {
  return STORE_EXAMPLES[gatewayScreenLocale(locale)];
}
