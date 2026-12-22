import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * A reader looks for a screen by the name on its rail tile, so the README and the guide's list of
 * screens name the page at `/work-status` as the tile does, in each language.
 */
const PAGES = {
  en: { readme: 'README.md', guide: 'docs/guide/what-is-atlas.md' },
  ko: { readme: 'README.ko.md', guide: 'docs-i18n/guide/ko/what-is-atlas.md' },
  ja: { readme: 'README.ja.md', guide: 'docs-i18n/guide/ja/what-is-atlas.md' },
  zh: { readme: 'README.zh.md', guide: 'docs-i18n/guide/zh/what-is-atlas.md' },
} as const;

type Locale = keyof typeof PAGES;

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

const boldNames = (text: string) => [...text.matchAll(/\*\*([^*]+)\*\*/g)].map((match) => match[1]);

describe.each(Object.keys(PAGES) as Locale[])('the work status page in the %s documents', (locale) => {
  const tile = (JSON.parse(read(`messages/${locale}/navRail.json`)) as { workStatus: string }).workStatus;

  it('carries its tile name in the README, as the lead and as the link', () => {
    const row = read(PAGES[locale].readme)
      .split('\n')
      .find((line) => line.startsWith('- ') && line.includes('](docs/features/work-status.md)'));
    expect(row, 'the README has no row for the page').toBeDefined();
    expect(boldNames(row!)[0]).toBe(tile);
    expect(row).toContain(`[${tile}](docs/features/work-status.md)`);
  });

  it("carries its tile name in the guide's list of screens", () => {
    const screens = read(PAGES[locale].guide)
      .split(/\n\s*\n/)
      .find((paragraph) => boldNames(paragraph).includes('Git'));
    expect(screens, 'the guide has no list of screens').toBeDefined();
    expect(boldNames(screens!)).toContain(tile);
  });
});
