#!/usr/bin/env node
/**
 * Takes the 1200x630 link-preview card of each language from the built website into
 * `public/og/<locale>.png`, and the English one into `public/og-image.png` too. The card is the
 * download page's own first screen: the claim, the product's name and the app's window at a finished
 * task's report, with everything a card cannot use left out. Japanese and Chinese use the operating
 * system's faces, so run it on macOS.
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
const CARD = { width: 1200, height: 630 };

const { values: options } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: { 'base-url': { type: 'string', default: 'http://127.0.0.1:3198' }, out: { type: 'string' } },
});

/** The page's first screen as a card: its claim larger, its controls and the file gone, the name in their place. */
const AS_A_CARD = `
  [data-testid=download-gnb] { visibility: hidden !important; }
  [data-testid=download-first] h1 ~ *, [data-testid=download-first] div:has(> h1) ~ *, [data-testid=download-first] figcaption, #download-needs { display: none !important; }
  [data-testid=download-first] { position: fixed; inset: 40px 80px auto; width: auto !important; padding: 0 !important; }
  [data-testid=download-first] h1 { max-width: 700px; min-height: 128px; font-size: 54px !important; line-height: 64px !important; }
  [data-testid=download-first] > div:first-child { position: fixed !important; inset: 0 !important; }
  #card-name { position: fixed; inset: 52px 80px auto auto; z-index: 9; display: flex; align-items: center; gap: 12px; font-size: 26px; line-height: 40px; color: var(--color-text-primary); }
  #card-name img { width: 40px; height: 40px; }
`;

async function takeCard(browser, locale, file) {
  const page = await browser.newPage({ viewport: CARD, reducedMotion: 'reduce' });
  await page.goto(`${options['base-url']}/${locale}/download/`);
  await page.getByTestId('download-window').waitFor();
  await page.addStyleTag({ content: AS_A_CARD });
  await page.evaluate(() => {
    const name = Object.assign(document.createElement('div'), { id: 'card-name' });
    const mark = document.querySelector('[data-testid=download-gnb] img').cloneNode();
    name.append(mark, 'Ontology Atlas');
    document.body.append(name);
    return Promise.all([mark.decode(), document.fonts.ready, ...[...document.querySelectorAll('[data-testid=download-first] img')].map((picture) => picture.decode())]);
  });
  const claim = await page.getByRole('heading', { level: 1 }).boundingBox();
  if (!claim || claim.height > 130) throw new Error(`${locale}: the claim is ${Math.round(claim?.height ?? 0)}px high, more than two lines`);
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
