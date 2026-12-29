import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { webpSize } from '../lib/webp-size';

/**
 * The screens the website serves as pictures: the Git screen for the READMEs and its structured data, and
 * the Overview's. A Korean capture that is a copy of the English one must fail: two languages are never
 * byte-identical.
 */
const DIR = join(process.cwd(), 'public', 'gateway');
const OVERVIEW = join(DIR, 'overview');
const SHOWN_IN = ['overview', 'app-picture'].map((folder) => join(process.cwd(), 'src', 'views', 'download', 'ui', folder));

describe('gateway screen captures: one per locale', () => {
  it('holds the Git screen in English and Korean, whole, and nothing no page or README reads', () => {
    expect(readdirSync(DIR).sort()).toEqual(['git.en.webp', 'git.ko.webp', 'overview']);
    const [english, korean] = ['en', 'ko'].map((locale) => readFileSync(join(DIR, `git.${locale}.webp`)));
    // A whole app window, 1336x860 CSS pixels at scale 2.
    for (const picture of [english!, korean!]) expect(webpSize(picture)).toEqual({ width: 2672, height: 1720 });
    expect(korean!.equals(english!), 'a Korean reader sees the English screen').toBe(false);
  });

  it('holds every picture the Overview shows in both languages at twice its written size, and no other', () => {
    const sizes = JSON.parse(readFileSync(join(OVERVIEW, 'sizes.json'), 'utf8')) as Record<string, [number, number]>;
    const names = Object.keys(sizes);
    expect(names.length).toBeGreaterThan(20);
    expect(readdirSync(OVERVIEW).sort()).toEqual([...names.flatMap((name) => [`${name}.en.webp`, `${name}.ko.webp`]), 'sizes.json'].sort());

    const page = SHOWN_IN.flatMap((folder) => readdirSync(folder).map((file) => join(folder, file)))
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    expect(names.filter((name) => !new RegExp(`['"]${name}['"]`).test(page)), 'pictures the page never shows').toEqual([]);

    const copies: string[] = [];
    for (const name of names) {
      const [english, korean] = ['en', 'ko'].map((locale) => readFileSync(join(OVERVIEW, `${name}.${locale}.webp`)));
      for (const picture of [english!, korean!]) {
        const { width, height } = webpSize(picture);
        const [cssWidth, cssHeight] = sizes[name]!;
        expect(Math.max(Math.abs(width - 2 * cssWidth), Math.abs(height - 2 * cssHeight)), `${name}: ${width}x${height} at scale 2`).toBeLessThanOrEqual(2);
      }
      if (korean!.equals(english!)) copies.push(name);
    }
    // These two hold lines of code and no word of the app.
    expect(copies, 'a Korean reader sees the English screen').toEqual(['review-is', 'review-was']);
  });
});
