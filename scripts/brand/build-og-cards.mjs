#!/usr/bin/env node
/**
 * Takes the 1200x630 link-preview cards of each language from the built website into `public/og/`,
 * and the English site card into `public/og-image.png` too. Each shows what its page opens on:
 *
 * - `<locale>.png`, the site's: the download page's opening whose words are large enough to read in a
 *   chat, at its last frame, with everything a card cannot use left out;
 * - `download-<locale>.png`: the lit receipt a phone sees there, taken from the page itself;
 * - `overview-<locale>.png`: the app's window with the agent's report in front.
 *
 * Every word on them is the page's own. Japanese and Chinese use the operating system's faces, so run
 * it on macOS.
 *
 * Usage: pnpm build:site
 *        node scripts/web/serve-built-folder.mjs --port=3198 &
 *        pnpm og:build -- [--base-url=http://127.0.0.1:3198] [--out=<dir>]
 */
import { chromium, devices } from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import sharp from 'sharp';

import { routing } from '../../src/i18n/routing.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OPENING = 'word';
const CARD = { width: 1200, height: 630 };
/** A one-line claim; Japanese needs the most room for it. */
const CLAIM_SIZE = { ja: 54 };
const DEFAULT_CLAIM_SIZE = 58;

const { values: options } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: { 'base-url': { type: 'string', default: 'http://127.0.0.1:3198' }, out: { type: 'string' } },
});
const folder = options.out ?? join(ROOT, 'public', 'og');

/** The page's first screen as a card: its claim larger, its controls and the file gone, the name in their place. */
const asACard = (claimSize) => `
  [data-testid=download-gnb] { visibility: hidden !important; }
  [data-testid=download-opening] h1 ~ *, [data-testid=download-stage-play], [data-testid=download-stage-another], [data-testid=download-opening] canvas ~ p, [data-testid=download-opening] p > span { display: none !important; }
  [data-testid=download-opening] { height: ${CARD.height}px !important; min-height: 0 !important; }
  [data-testid=download-opening] h1 { font-size: ${claimSize}px !important; }
  [data-testid=download-opening] > div:has(h1) { padding-top: 40px !important; }
  #card-name { position: fixed; inset: auto 0 36px; z-index: 9; display: flex; align-items: center; justify-content: center; gap: 12px; font-size: 28px; line-height: 40px; color: var(--color-text-primary); }
  #card-name img { width: 40px; height: 40px; }
`;

async function takeSiteCard(browser, locale) {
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
  await keep(page, page.getByRole('heading', { level: 1 }), locale);
}

/** A card drawn over the page, whose letters and colours it uses. */
const DRAWN = `
  #card { position: fixed; inset: 0; z-index: 2147483647; overflow: hidden; background: #0c0c0b; color: var(--color-text-primary); isolation: isolate; }
  #card::after { position: absolute; inset: 0; z-index: 8; opacity: .05; content: ''; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E"); }
  #card .claim { position: absolute; z-index: 6; inset: 40px 0 auto; text-align: center; font-weight: 600; line-height: 1.16; letter-spacing: -.026em; white-space: pre; }
  #card .name { position: absolute; z-index: 7; inset: auto 0 36px; display: flex; align-items: center; justify-content: center; gap: 12px; font-size: 28px; line-height: 40px; }
  #card .name img { width: 40px; height: 40px; }
  #card .fire { position: absolute; z-index: 1; }
  #card .floor { position: absolute; z-index: 5; inset: auto 0 0; background: linear-gradient(transparent, #0c0c0b var(--solid)); }

  /* The lit slip, its foot in the dark. */
  #card.download .fire { left: -60px; top: -60px; width: 1320px; height: 780px; background: radial-gradient(closest-side, rgba(255,206,120,.9) 0, rgba(250,184,84,.7) 26%, rgba(232,146,48,.46) 46%, rgba(176,98,26,.24) 64%, rgba(96,48,14,.08) 84%, transparent 100%); }
  #card.download .slip { position: absolute; z-index: 2; left: 240px; top: 136px; width: 720px; }
  #card.download .floor { --solid: 38%; height: 190px; }

  /* The app's window, and its report come forward from its own place in it. */
  #card.overview .fire { left: 420px; top: 90px; width: 900px; height: 620px; background: radial-gradient(closest-side, rgba(255,206,120,.8) 0, rgba(250,184,84,.6) 30%, rgba(232,146,48,.34) 54%, rgba(176,98,26,.14) 76%, transparent 100%); }
  #card.overview .app { position: absolute; z-index: 2; left: 60px; top: 184px; width: 1040px; border-radius: 13px; filter: brightness(.86); }
  #card.overview .edge { position: absolute; z-index: 2; left: 60px; top: 184px; width: 1040px; height: 559px; border-radius: 13px; background: radial-gradient(420px 300px at 800px 190px, rgba(250,184,84,.2), transparent); box-shadow: inset 0 1px 0 rgba(255,255,255,.42), inset 0 0 0 1px rgba(255,255,255,.1); }
  #card.overview .report { position: absolute; z-index: 3; left: 560px; top: 212px; width: 580px; height: 418px; overflow: hidden; border-radius: 16px; background: #363534; box-shadow: 0 0 0 1px rgba(255,255,255,.14), 0 30px 50px -10px #000, 0 0 70px rgba(0,0,0,.7); }
  #card.overview .report img { display: block; width: 100%; }
  #card.overview .report::after { position: absolute; inset: 0; background: radial-gradient(70% 34% at 50% 34%, rgba(255,186,84,.42), rgba(255,170,60,.18) 55%, transparent); mix-blend-mode: screen; content: ''; }
  #card.overview .floor { --solid: 44%; height: 212px; }
`;

const messagesOf = (locale, name) => JSON.parse(readFileSync(join(ROOT, 'messages', locale, `${name}.json`), 'utf8'));
/** The app is shown in Korean and in English; Japanese and Chinese readers see the English one, as on the page. */
const picture = (name, locale) => `<img src="/gateway/overview/${name}.${locale === 'ko' ? 'ko' : 'en'}.webp">`;

/** The finished, lit slip as the phone's page holds it, at the density its canvas is drawn in. */
async function takeSlip(browser, locale) {
  const page = await browser.newPage({ ...devices['iPhone 15'], viewport: { width: 760, height: 1500 } });
  await page.goto(`${options['base-url']}/${locale}/download/`);
  const slip = page.getByTestId('download-phone-slip').locator('canvas');
  await slip.waitFor({ state: 'attached' });
  const { width, data } = await slip.evaluate((canvas) => ({ width: canvas.width, data: canvas.toDataURL() }));
  if (width < 720) throw new Error(`${locale}: the slip is only ${width}px wide, too coarse for the card`);
  await page.close();
  return data;
}

const DRAWN_CARDS = {
  download: async (browser, locale) => ({
    claim: messagesOf(locale, 'download').openings.receipt.title,
    size: { ja: 50 }[locale] ?? 58,
    shows: `<img class="slip" src="${await takeSlip(browser, locale)}">`,
  }),
  overview: async (_, locale) => {
    const { head1, head2 } = messagesOf(locale, 'overview').story.moments.start;
    return {
      claim: `${head1}\n${head2}`,
      size: { ko: 50, ja: 50 }[locale] ?? 52,
      shows: `${picture('wide-report', locale).replace('<img', '<img class="app"')}<div class="edge"></div><div class="report">${picture('report', locale)}</div>`,
    };
  },
};

async function takeDrawnCard(browser, kind, locale) {
  const { claim, size, shows } = await DRAWN_CARDS[kind](browser, locale);
  const page = await browser.newPage({ viewport: CARD, reducedMotion: 'reduce' });
  await page.goto(`${options['base-url']}/${locale}/download/`);
  await page.evaluate(
    async ({ css, kind: name, words, px, html }) => {
      document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
      const mark = document.querySelector('[data-testid=download-gnb] img').src;
      const card = Object.assign(document.createElement('div'), { id: 'card', className: name });
      card.innerHTML = `<div class="fire"></div>${html}<div class="floor"></div><p class="claim"><span></span></p><div class="name"><img src="${mark}">Ontology Atlas</div>`;
      const said = card.querySelector('.claim');
      said.style.fontSize = `${px}px`;
      said.firstChild.textContent = words;
      document.body.append(card);
      await Promise.all([...card.querySelectorAll('img')].map((image) => image.decode()));
      await document.fonts.ready;
    },
    { css: DRAWN, kind, words: claim, px: size, html: shows },
  );
  await keep(page, page.locator('#card .claim span'), `${kind}-${locale}`);
}

/** Writes the card once its claim fits, and closes its page. */
async function keep(page, claim, name) {
  const { width } = (await claim.boundingBox()) ?? { width: 0 };
  if (width === 0 || width > CARD.width - 80) throw new Error(`${name}: the claim is ${Math.round(width)}px wide, which does not fit the card`);
  const file = join(folder, `${name}.png`);
  // 256 colours, dithered: under half the bytes, so a chat shows the card sooner, and the light keeps no steps.
  await sharp(await page.screenshot()).png({ palette: true, colours: 256, dither: 1, effort: 10 }).toFile(file);
  await page.close();
  console.log(`[og] ${relative(ROOT, file)}`);
}

mkdirSync(folder, { recursive: true });
const browser = await chromium.launch();
try {
  await Promise.all(routing.locales.flatMap((locale) => [takeSiteCard(browser, locale), ...Object.keys(DRAWN_CARDS).map((kind) => takeDrawnCard(browser, kind, locale))]));
  if (!options.out) copyFileSync(join(folder, 'en.png'), join(ROOT, 'public', 'og-image.png'));
} finally {
  await browser.close();
}
