/** Message catalogues and locale routing. */

/** A part, there or in a feature's own folder, or the composite a pre-split branch still tracks. */
const MESSAGE_CATALOGUE = /^(?:src\/features\/[^/]+\/)?messages\/(?:[^/]+\/)?[^/]+\.json$/;

export const rules = [
  {
    order: 980,
    // Copy is also the input of gates that read what a screen claims it can do.
    command: 'pnpm test:desktop:check',
    reason: 'message copy changed — the desktop routing gate reads these strings for capability claims',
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
