/**
 * Captured once per locale (`public/gateway/<file>.<locale>.webp`), or a visitor sees the app in a
 * language it will not speak to them. `scripts/download/capture-gateway-screens.mjs` shoots both, and the
 * contract `tests/contract/brand/gateway-screen-assets.contract.test.ts` checks they are not one file twice.
 */
export const GATEWAY_SCREEN_LOCALES = ['ko', 'en'] as const;

export type GatewayScreenLocale = (typeof GATEWAY_SCREEN_LOCALES)[number];

/** The locale whose captures a page in `locale` shows. */
export function gatewayScreenLocale(locale: string): GatewayScreenLocale {
  return GATEWAY_SCREEN_LOCALES.find((shot) => shot === locale) ?? 'en';
}
