/**
 * Captured once per locale (`public/gateway/<file>.<locale>.webp`), or a visitor sees the app in a
 * language it will not speak to them. `scripts/download/capture-gateway-screens.mjs` shoots both, and the
 * contract `tests/contract/brand/gateway-screen-assets.contract.test.ts` checks they are not one file twice.
 * `map`, the Overview's first screen, is not in that script yet: it is `/topology/?e2e=1` on this
 * repository with Meaning write safety selected, shot at the same size.
 */
export const GATEWAY_SCREEN_LOCALES = ['ko', 'en'] as const;

export const GATEWAY_SCREEN_FILES = [
  'harness',
  'library',
  'automations',
  'projects',
  'changes',
  'git',
  'map',
] as const;
export type GatewayScreenFile = (typeof GATEWAY_SCREEN_FILES)[number];

export const GATEWAY_SCREEN_PIXELS = { width: 2672, height: 1720 } as const;

export function gatewayScreenSrc(file: GatewayScreenFile, locale: string): string {
  const shot = (GATEWAY_SCREEN_LOCALES as readonly string[]).includes(locale) ? locale : 'en';
  return `/gateway/${file}.${shot}.webp`;
}
