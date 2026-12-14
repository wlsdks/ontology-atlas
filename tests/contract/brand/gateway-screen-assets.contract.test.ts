import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  GATEWAY_SCREEN_FILES,
  GATEWAY_SCREEN_LOCALES,
  GATEWAY_SCREEN_PIXELS,
  gatewayScreenSrc,
  HERO_PICTURES,
  heroPictureSrc,
  ORGANIZATION_PICTURE,
  organizationPictureSrc,
} from '@/views/download/model/gateway-screens';

import { webpSize } from '../lib/webp-size';

/**
 * A Korean capture that is a copy of the English one must fail: captures of one screen in two
 * languages are never byte-identical. Size is read from the WebP header.
 */

const DIR = join(process.cwd(), 'public', 'gateway');

const read = (file: string, locale: string) =>
  readFileSync(join(process.cwd(), 'public', gatewayScreenSrc(file as never, locale)));

describe('gateway screen captures — one set per locale', () => {
  it('there are registered screens — it does not pass empty-handed', () => {
    expect(GATEWAY_SCREEN_FILES.length).toBeGreaterThan(0);
    expect(GATEWAY_SCREEN_LOCALES.length).toBeGreaterThan(0);
  });

  for (const file of GATEWAY_SCREEN_FILES) {
    for (const locale of GATEWAY_SCREEN_LOCALES) {
      it(`${file}.${locale}.webp — exists, is over 10KB, and has the capture size`, () => {
        const buffer = read(file, locale);
        expect(buffer.length, `${file}.${locale}.webp is too small`).toBeGreaterThan(10_000);
        expect(webpSize(buffer)).toEqual(GATEWAY_SCREEN_PIXELS);
      });
    }

    it(`${file}: the two locales are not the same file`, () => {
      expect(
        read(file, 'ko').equals(read(file, 'en')),
        `${file}.ko.webp and ${file}.en.webp are the same file — a Korean visitor sees the English screen`,
      ).toBe(false);
    });
  }

  for (const [picture, { width, height }] of Object.entries(HERO_PICTURES)) {
    const pixels = { width: width * 2, height: height * 2 };
    it(`the hero's ${picture} picture exists in each locale at its CSS size at scale 2, not one file twice`, () => {
      const [first, ...rest] = GATEWAY_SCREEN_LOCALES.map((locale) => {
        const src = heroPictureSrc(picture as never, locale);
        const buffer = readFileSync(join(process.cwd(), 'public', src));
        expect(buffer.length, src).toBeGreaterThan(10_000);
        expect(webpSize(buffer), src).toEqual(pixels);
        return buffer;
      });
      for (const other of rest) expect(other.equals(first!)).toBe(false);
    });
  }

  it('the organization picture exists at its CSS size at scale 2', () => {
    const buffer = readFileSync(join(process.cwd(), 'public', organizationPictureSrc('en')));
    expect(buffer.length).toBeGreaterThan(10_000);
    expect(webpSize(buffer)).toEqual({ width: ORGANIZATION_PICTURE.width * 2, height: ORGANIZATION_PICTURE.height * 2 });
    expect(organizationPictureSrc('ko')).toBe(organizationPictureSrc('en'));
  });

  it('no old capture without a locale and no unregistered capture remains', () => {
    const expected = new Set(
      [...GATEWAY_SCREEN_FILES, ...Object.values(HERO_PICTURES).map(({ file }) => file)]
        .flatMap((file) => GATEWAY_SCREEN_LOCALES.map((locale) => `${file}.${locale}.webp`))
        .concat(ORGANIZATION_PICTURE.locales.map((locale) => `${ORGANIZATION_PICTURE.file}.${locale}.webp`)),
    );
    const strays = readdirSync(DIR).filter((name) => !expected.has(name));
    expect(strays, 'a capture nobody reads only adds to the shipped size').toEqual([]);
  });

  it('a locale without a capture set reads the English captures', () => {
    expect(gatewayScreenSrc('git', 'ja')).toBe('/gateway/git.en.webp');
    expect(gatewayScreenSrc('git', 'ko')).toBe('/gateway/git.ko.webp');
  });
});
