/**
 * Captured once per locale (`public/gateway/<file>.<locale>.webp`), or a visitor sees the app in a
 * language it will not speak to them. `scripts/download/capture-gateway-screens.mjs` shoots both, and the
 * contract `tests/contract/brand/gateway-screen-assets.contract.test.ts` checks they are not one file twice.
 * `harness` is no tab of the screens stage (the Harness film shows that screen); the READMEs show it.
 * The `start-*` captures are the three states the start stage swaps through (`START_STATES`).
 */
export const GATEWAY_SCREEN_LOCALES = ['ko', 'en'] as const;

export const GATEWAY_SCREEN_FILES = [
  'harness',
  'library',
  'automations',
  'projects',
  'changes',
  'git',
  'start-folder',
  'start-map',
  'start-mcp',
] as const;
export type GatewayScreenFile = (typeof GATEWAY_SCREEN_FILES)[number];

export const GATEWAY_SCREEN_PIXELS = { width: 2672, height: 1720 } as const;

/** The start stage's states in order: the folder choice, the map, Agents › MCP connected. */
export const START_STATES = ['start-folder', 'start-map', 'start-mcp'] as const satisfies readonly GatewayScreenFile[];

function shotLocale(locale: string, shot: readonly string[]): string {
  return shot.includes(locale) ? locale : 'en';
}

export function gatewayScreenSrc(file: GatewayScreenFile, locale: string): string {
  return `/gateway/${file}.${shotLocale(locale, GATEWAY_SCREEN_LOCALES)}.webp`;
}

/**
 * The Overview's two doors, one picture each: a 630×489 CSS-pixel crop of an app capture at scale 2,
 * cut by the capture script (`--only=hero-map`, `--only=door-organization`). No Korean organization
 * sample exists, so the FDE picture is English in every language and its caption says so.
 */
export const DOOR_PICTURES = {
  code: { file: 'map', locales: GATEWAY_SCREEN_LOCALES },
  fde: { file: 'organization-map', locales: ['en'] },
} as const satisfies Record<string, { file: string; locales: readonly string[] }>;
export type Door = keyof typeof DOOR_PICTURES;

export const DOOR_PICTURE_PIXELS = { width: 1260, height: 978 } as const;

export function doorPictureSrc(door: Door, locale: string): string {
  const { file, locales } = DOOR_PICTURES[door];
  return `/gateway/${file}.${shotLocale(locale, locales)}.webp`;
}

/** The door's before state, the same crop shot as the folder stood before its change (`door-motion.ts`). */
export function doorBeforeSrc(door: Door, locale: string): string {
  return doorPictureSrc(door, locale).replace(/\.(\w+)\.webp$/, '-before.$1.webp');
}
