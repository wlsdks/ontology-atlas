#!/usr/bin/env node
/**
 * Takes the 1200x630 link-preview card of each language from the built website into
 * `public/og/<locale>.png`, and the English one into `public/og-image.png` too. The card is the
 * download page's own first screen, on the opening whose words are large enough to read in a chat:
 * the claim, the scene at its last frame and the product's name, with everything a card cannot use
 * left out. So whoever follows a link lands on the picture the link showed. Japanese and Chinese
 * use the operating system's faces, so run it on macOS.
 *
 * Usage: pnpm build:site
 *        node scripts/web/serve-built-folder.mjs --port=3198 &
 *        pnpm og:build -- [--base-url=http://127.0.0.1:3198] [--out=<dir>]
 */
import { chromium } from '@playwright/test';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';

import { routing } from '../../src/i18n/routing.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OPENING = 'word';
const CARD = { width: 1200, height: 630 };
/** The claim stands on one line; Japanese needs the most room for it. */
const CLAIM_SIZE = { ja: 54 };
const DEFAULT_CLAIM_SIZE = 58;

const { values: options } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: { 'base-url': { type: 'string', default: 'http://127.0.0.1:3198' }, out: { type: 'string' } },
});

/** The page's first screen as a card: its claim larger, its controls and the file gone, the name in their place. */
const asACard = (claimSize) => `
  [data-testid=download-gnb], [data-testid=download-opening] h1 ~ *, [data-testid=download-stage-play], [data-testid=download-stage-another], [data-testid=download-opening] canvas ~ p, [data-testid=download-opening] p > span { display: none !important; }
  [data-testid=download-opening] { height: ${CARD.height}px !important; min-height: 0 !important; }
  [data-testid=download-opening] h1 { font-size: ${claimSize}px !important; }
  [data-testid=download-opening] > div:has(h1) { padding-top: 40px !important; }
  #card-name { position: fixed; inset: auto 0 36px; z-index: 9; display: flex; align-items: center; justify-content: center; gap: 12px; font-size: 28px; line-height: 40px; color: var(--color-text-primary); }
  #card-name img { width: 40px; height: 40px; }
`;

async function takeCard(browser, locale, file) {
  const page = await browser.newPage({ viewport: CARD, reducedMotion: 'reduce' });
  // The scene measures its place under the claim when it is staged, so the card's styles come before it.
  await page.addInitScript((css) => {
    document.addEventListener('DOMContentLoaded', () => {
      document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
    });
  }, asACard(CLAIM_SIZE[locale] ?? DEFAULT_CLAIM_SIZE));
  await page.goto(`${options['base-url']}/${locale}/download/?scene=${OPENING}`);
  await page.getByTestId('download-stage-play').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const name = Object.assign(document.createElement('div'), { id: 'card-name' });
    const mark = document.querySelector('[data-testid=download-gnb] img').cloneNode();
    name.append(mark, 'Ontology Atlas');
    document.body.append(name);
    return Promise.all([mark.decode(), document.fonts.ready]);
  });
  const claim = await page.getByRole('heading', { level: 1 }).boundingBox();
  if (!claim || claim.width > CARD.width - 80) throw new Error(`${locale}: the claim is ${Math.round(claim?.width ?? 0)}px wide, too wide for the card`);
  // 256 colours, dithered: under half the bytes, so a chat shows the card sooner, and the light keeps no steps.
  await sharp(await page.screenshot()).png({ palette: true, colours: 256, dither: 1, effort: 10 }).toFile(file);
  await page.close();
  console.log(`[og] ${relative(ROOT, file)}`);
}

const folder = options.out ?? join(ROOT, 'public', 'og');
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch();
try {
  await Promise.all(routing.locales.map((locale) => takeCard(browser, locale, join(folder, `${locale}.png`))));
  if (!options.out) copyFileSync(join(folder, 'en.png'), join(ROOT, 'public', 'og-image.png'));
} finally {
  await browser.close();
}
