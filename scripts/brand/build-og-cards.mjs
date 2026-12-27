#!/usr/bin/env node
/**
 * Bakes the 1200x630 link-preview card per locale into `public/og/<locale>.png`, and the English
 * card into `public/og-image.png`. The picture is the report on the Overview's first screen, the
 * app's own (`public/gateway/work-left-out.<locale>.webp`, English where no capture exists in that
 * language), set into the card's lower right and running past its edge as the report does; headline and fact line come from
 * `messages/<locale>/download.json`. Moru's face and the centred headline stay inside the middle
 * 630x630 square that some apps crop a link card to. Japanese and Chinese use the operating
 * system's CJK faces (`app/styles/lang-cjk.css`), so run it on macOS.
 *
 * Usage: node scripts/brand/build-og-cards.mjs [--out <dir>]
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const sharp = require('sharp');

const LOCALES = ['en', 'ko', 'ja', 'zh'];
const WIDTH = 1200;
const HEIGHT = 630;
const MORU = { path: 'assets/brand/mascot/mascot-presentation-128.png', scale: 4, x: 70, y: 232 };
const PLATFORMS = 'macOS · Linux · Windows';

/** Values of `app/styles/tokens.css` and `base-map-tokens.css` (dark), which a raster cannot read. */
const INK = {
  canvas: '#0b0b0a',
  primary: '#f3f2ee',
  secondary: '#d2d0c9',
  tertiary: '#a4a29b',
  borderStrong: 'rgba(255, 255, 255, 0.14)',
};

/** The headline's tallest block: the two one-line rows the card was laid out for at 68px. */
const HEADLINE_MAX_PX = 170;
/** The report's place: its top left, the width it is drawn at, and its corner (`--radius-panel` at that scale). */
const WINDOW = { x: 548, y: 352, width: 580, radius: 18 };
/** Locales with their own capture (`GATEWAY_SCREEN_LOCALES`); the others show the English one. */
const WINDOW_LOCALES = ['en', 'ko'];

const LANG = { en: 'en', ko: 'ko', ja: 'ja', zh: 'zh-Hans' };
const CJK_STACK = {
  en: '',
  ko: '',
  ja: '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", "Noto Sans CJK JP",',
  zh: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", "Noto Sans CJK SC",',
};
const LATIN_RANGE = 'U+0000-024F, U+2000-206F, U+20A0-20CF, U+2100-214F, U+2190-21FF';

function messagesFor(locale) {
  const file = join(ROOT, 'messages', locale, 'download.json');
  const json = JSON.parse(readFileSync(file, 'utf8'));
  const lines = { 'hero.titleLine1': json.hero?.titleLine1, 'hero.titleLine2': json.hero?.titleLine2, eyebrow: json.eyebrow };
  for (const [key, value] of Object.entries(lines)) {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${file} lacks ${key}`);
  }
  return { line1: lines['hero.titleLine1'], line2: lines['hero.titleLine2'], fact: `${json.eyebrow} · ${PLATFORMS}` };
}

const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const dataUrl = (buffer, type) => `data:${type};base64,${buffer.toString('base64')}`;

async function moruDataUrl() {
  const file = join(ROOT, MORU.path);
  const { width, height } = await sharp(file).metadata();
  const scaled = await sharp(file)
    .resize(width * MORU.scale, height * MORU.scale, { kernel: 'nearest' })
    .png()
    .toBuffer();
  return { url: dataUrl(scaled, 'image/png'), width: width * MORU.scale, height: height * MORU.scale };
}

async function compassDataUrl() {
  const scaled = await sharp(join(ROOT, 'public/brand/icon-dark.png')).resize(96, 96).png().toBuffer();
  return dataUrl(scaled, 'image/png');
}

async function windowDataUrl(locale) {
  const shot = WINDOW_LOCALES.includes(locale) ? locale : 'en';
  const scaled = await sharp(join(ROOT, 'public/gateway', `work-left-out.${shot}.webp`)).resize({ width: WINDOW.width }).png().toBuffer();
  return dataUrl(scaled, 'image/png');
}

function cardHtml({ locale, copy, fontUrl, moru, compass, window }) {
  const stack = `"OG Latin", ${locale === 'ko' ? '"OG Sans",' : ''} ${CJK_STACK[locale]} "OG Sans", sans-serif`;
  return `<!doctype html><html lang="${LANG[locale]}"><head><meta charset="utf-8"><style>
@font-face { font-family: "OG Sans"; src: url(${fontUrl}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: "OG Latin"; src: url(${fontUrl}) format("woff2"); font-weight: 100 900; unicode-range: ${LATIN_RANGE}; }
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body { width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; }
body { position: relative; font-family: ${stack}; color: ${INK.primary}; -webkit-font-smoothing: antialiased; background: ${INK.canvas}; }
.window { position: absolute; left: ${WINDOW.x}px; top: ${WINDOW.y}px; width: ${WINDOW.width}px; border: 1px solid ${INK.borderStrong}; border-bottom: 0; border-radius: ${WINDOW.radius}px ${WINDOW.radius}px 0 0; }
.moru { position: absolute; left: ${MORU.x}px; top: ${MORU.y}px; width: ${moru.width}px; height: ${moru.height}px; image-rendering: pixelated; }
.copy { position: absolute; left: 64px; right: 64px; top: 44px; display: flex; flex-direction: column; align-items: center; text-align: center; }
.brand { display: flex; align-items: center; gap: 12px; font-weight: 650; font-size: 28px; letter-spacing: -0.01em; color: ${INK.secondary}; }
.brand img { width: 44px; height: 44px; }
h1 { margin-top: 26px; font-weight: 720; line-height: 1.12; letter-spacing: -0.025em; white-space: nowrap; }
h1 span { display: block; width: max-content; margin: 0 auto; }
h1 .first { color: ${INK.secondary}; }
h1 .second { width: auto; white-space: normal; text-wrap: balance; }
html:lang(ko) h1 .second { word-break: keep-all; }
html:lang(ja) h1 .second { word-break: auto-phrase; }
html:lang(ko) h1, html:lang(ja) h1, html:lang(zh-Hans) h1 { letter-spacing: -0.01em; line-height: 1.16; }
html:lang(ja) h1, html:lang(zh-Hans) h1 { font-feature-settings: "palt"; letter-spacing: 0; }
.fact { margin-top: 18px; font-size: 28px; font-weight: 560; color: ${INK.tertiary}; }
</style></head><body>
<img class="window" src="${window}" alt="">
<img class="moru" src="${moru.url}" alt="">
<div class="copy">
  <div class="brand"><img src="${compass}" alt="">Ontology Atlas</div>
  <h1 id="headline"><span class="first">${escapeHtml(copy.line1)}</span><span class="second">${escapeHtml(copy.line2)}</span></h1>
  <div class="fact">${escapeHtml(copy.fact)}</div>
</div>
</body></html>`;
}

/**
 * Largest headline size, from 68px down, whose first line fits the copy column on one line and whose
 * second wraps to at most two, the whole headline no taller than `HEADLINE_MAX_PX`. A full-width
 * comma or full stop ending the first line may hang by half its em box, where it draws no ink.
 */
async function fitHeadline(page) {
  return page.evaluate((maxHeight) => {
    const headline = document.getElementById('headline');
    const [first, second] = headline.children;
    const column = headline.parentElement.clientWidth;
    const inkWidth = (line) => {
      const text = line.firstChild;
      const width = line.getBoundingClientRect().width;
      if (!text || !/[、。，．]$/.test(text.data)) return width;
      const range = document.createRange();
      range.setStart(text, text.data.length - 1);
      range.setEnd(text, text.data.length);
      return width - range.getBoundingClientRect().width / 2;
    };
    const lineCount = (line) => Math.round(line.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(line).lineHeight));
    let size = 68;
    for (; size > 40; size -= 1) {
      headline.style.fontSize = `${size}px`;
      if (inkWidth(first) <= column && lineCount(second) <= 2 && headline.getBoundingClientRect().height <= maxHeight) break;
    }
    return size;
  }, HEADLINE_MAX_PX);
}

async function main() {
  const outArg = process.argv.indexOf('--out');
  const outDir = outArg > -1 ? process.argv[outArg + 1] : join(ROOT, 'public', 'og');
  mkdirSync(outDir, { recursive: true });

  const fontUrl = dataUrl(
    readFileSync(join(ROOT, 'node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2')),
    'font/woff2',
  );
  const moru = await moruDataUrl();
  const compass = await compassDataUrl();

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    for (const locale of LOCALES) {
      const copy = messagesFor(locale);
      const window = await windowDataUrl(locale);
      await page.setContent(cardHtml({ locale, copy, fontUrl, moru, compass, window }), { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const size = await fitHeadline(page);
      const shot = await page.screenshot({ type: 'png' });
      // Full colour: a 256-colour palette moves Moru's rarest ink, which the raster test audits.
      const png = await sharp(shot).png({ compressionLevel: 9 }).toBuffer();
      const target = join(outDir, `${locale}.png`);
      writeFileSync(target, png);
      if (locale === 'en' && outArg === -1) writeFileSync(join(ROOT, 'public', 'og-image.png'), png);
      console.log(`[og] ${relative(ROOT, target)} ${Math.round(png.length / 1024)} KB, headline ${size}px`);
    }
  } finally {
    await browser.close();
  }
}

await main();
