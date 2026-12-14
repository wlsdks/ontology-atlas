/**
 * Captured once per locale (`public/gateway/<file>.<locale>.webp`), or a visitor sees the app in a
 * language it will not speak to them. `scripts/download/capture-gateway-screens.mjs` shoots both, and the
 * contract `tests/contract/brand/gateway-screen-assets.contract.test.ts` checks they are not one file twice.
 * `harness`, `library`, `projects` and `changes` are the READMEs' pictures; the Overview shows the rest.
 */
export const GATEWAY_SCREEN_LOCALES = ['ko', 'en'] as const;

/** Whole app windows, 1336×860 CSS pixels at scale 2. */
export const GATEWAY_SCREEN_FILES = [
  'harness',
  'library',
  'projects',
  'changes',
  'git',
  'start-map',
  'concept-file',
  'start-path',
] as const;
export type GatewayScreenFile = (typeof GATEWAY_SCREEN_FILES)[number];

export const GATEWAY_SCREEN_PIXELS = { width: 2672, height: 1720 } as const;
/** A whole window's size in CSS pixels, the size its picture is drawn from. */
export const GATEWAY_SCREEN_CSS = { width: 1336, height: 860 } as const;

function shotLocale(locale: string, shot: readonly string[]): string {
  return shot.includes(locale) ? locale : 'en';
}

export function gatewayScreenSrc(file: GatewayScreenFile, locale: string): string {
  return `/gateway/${file}.${shotLocale(locale, GATEWAY_SCREEN_LOCALES)}.webp`;
}

/**
 * The hero's two pictures, in CSS pixels at scale 2 (`--only=hero-window`): the map of this
 * repository in a 1240×720 window, and the same shot cut to its open panel for a phone, which draws
 * it at 1:1.
 */
export const HERO_PICTURES = {
  window: { file: 'hero-window', width: 1240, height: 720 },
  narrow: { file: 'hero-window-narrow', width: 342, height: 400 },
} as const satisfies Record<string, { file: string; width: number; height: number }>;
export type HeroPicture = keyof typeof HERO_PICTURES;

export function heroPictureSrc(picture: HeroPicture, locale: string): string {
  return `/gateway/${HERO_PICTURES[picture].file}.${shotLocale(locale, GATEWAY_SCREEN_LOCALES)}.webp`;
}

/**
 * The organization row's picture: a 630×489 CSS-pixel crop of the Organization Map at scale 2
 * (`--only=organization-map`). No Korean organization sample exists, so it is English in every
 * language and its caption says so.
 */
export const ORGANIZATION_PICTURE = { file: 'organization-map', locales: ['en'], width: 630, height: 489 } as const;

export function organizationPictureSrc(locale: string): string {
  return `/gateway/${ORGANIZATION_PICTURE.file}.${shotLocale(locale, ORGANIZATION_PICTURE.locales)}.webp`;
}
