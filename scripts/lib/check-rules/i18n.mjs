/** Message catalogues and locale routing. */

/** A part, there or in a feature's own folder, or the composite a pre-split branch still tracks. */
const MESSAGE_CATALOGUE = /^(?:src\/features\/[^/]+\/)?messages\/(?:[^/]+\/)?[^/]+\.json$/;

/**
 * The tests of `pnpm test:desktop:check` that read a message, or the folders they stand in. With every
 * word of every locale broken, the other 59 stayed green (2026-12-25).
 */
export const DESKTOP_COPY_TESTS = Object.freeze([
  'scripts/desktop/check-desktop-readiness.test.mjs',
  'scripts/desktop/desktop-smoke.test.mjs',
  'scripts/download/check-hosted-download-surface.test.mjs',
  'scripts/lib/i18n/locale-vocabulary.test.mjs',
  'scripts/verify-macos/verify-macos-app-launch.payload-contract.test.mjs',
  'scripts/verify-macos/verify-macos-app-launch.relation-marker-validators.test.mjs',
  'scripts/verify-windows/verify-windows-app-launch.test.mjs',
  'scripts/web/check-seo-surface.test.mjs',
]);
export const DESKTOP_COPY_COMMAND = `node --test ${DESKTOP_COPY_TESTS.join(' ')}`;

export const rules = [
  {
    order: 980,
    // Copy is also the input of gates that read what a screen claims it can do.
    command: DESKTOP_COPY_COMMAND,
    reason: 'message copy changed — the desktop checkers read these strings for what a screen claims it can do',
    matches: [MESSAGE_CATALOGUE],
  },
  {
    order: 990,
    command: 'pnpm test:i18n:messages',
    reason: 'locale routing or message catalog changed',
    matches: [
      MESSAGE_CATALOGUE,
      /^src\/i18n\/.*\.ts$/,
      /^scripts\/i18n\/(?:validate-messages\.test|build-messages(?:\.test)?)\.mjs$/,
    ],
  },
];
