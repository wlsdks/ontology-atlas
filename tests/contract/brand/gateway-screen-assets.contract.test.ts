import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DOWNLOAD_SHOTS } from '@/views/download/model/download-shots';
import { GATEWAY_SCREEN_LOCALES, gatewayScreenLocale } from '@/views/download/model/gateway-screens';
import { pieceSrc, workPieces, type PieceName } from '@/views/download/model/work-pieces';

import { webpSize } from '../lib/webp-size';

/**
 * A Korean capture that is a copy of the English one must fail: captures of one screen in two
 * languages are never byte-identical. Size is read from the WebP header, and must be the size the
 * page reserves at the capture's scale, or the picture jumps when it loads.
 */

const DIR = join(process.cwd(), 'public', 'gateway');
/** `PIECE_SCALE` in `scripts/download/gateway-capture/work/work-pieces.ts`. */
const PIECE_SCALE = 4;

/** Pixels each picture must have, by the name before its locale. */
const PICTURES = (locale: string): Record<string, { width: number; height: number }> => ({
  // The READMEs' picture: a whole app window, 1336x860 CSS pixels at scale 2.
  git: { width: 2672, height: 1720 },
  ...DOWNLOAD_SHOTS,
  ...Object.fromEntries(
    Object.entries(workPieces(locale).sizes).map(([name, { width, height }]) => [name, { width: width * PIECE_SCALE, height: height * PIECE_SCALE }]),
  ),
});

/** The app's icon has no words, so every language shows one file. */
const APP_ICON = 'download-app-icon.webp';

const read = (name: string, locale: string) => readFileSync(join(DIR, `${name}.${locale}.webp`));

describe('gateway screen captures: one set per locale', () => {
  for (const name of Object.keys(PICTURES('en'))) {
    it(`${name} exists in each locale at the size the page keeps for it, not one file twice`, () => {
      const [first, ...rest] = GATEWAY_SCREEN_LOCALES.map((locale) => {
        const buffer = read(name, locale);
        expect(webpSize(buffer), `${name}.${locale}.webp`).toEqual(PICTURES(locale)[name]);
        return buffer;
      });
      for (const other of rest) expect(other.equals(first!), `${name}: a Korean visitor sees the English screen`).toBe(false);
    });
  }

  it('no capture is left that no page or README reads', () => {
    const expected = new Set([APP_ICON, ...GATEWAY_SCREEN_LOCALES.flatMap((locale) => Object.keys(PICTURES(locale)).map((name) => `${name}.${locale}.webp`))]);
    expect(readdirSync(DIR).filter((name) => !expected.has(name))).toEqual([]);
  });

  it('a locale without a capture set reads the English captures', () => {
    expect(gatewayScreenLocale('ja')).toBe('en');
    expect(pieceSrc('work-ask' satisfies PieceName, 'zh')).toBe('/gateway/work-ask.en.webp');
    expect(pieceSrc('work-ask', 'ko')).toBe('/gateway/work-ask.ko.webp');
  });
});
