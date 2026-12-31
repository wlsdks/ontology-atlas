import { describe, expect, it } from 'vitest';

import { routing } from '@/i18n/routing';
import { SITE_URL } from '@/shared/config';
import { CHANGELOG_CONTENT_LOCALES, GUIDE_ENTRY_PAGE, GUIDE_PAGES } from '@/views/gateway-doc';

import { sitemapEntries, sitemapXml } from '../../../../scripts/web/site/sitemap';

const PUBLIC_STATIC_PATHS = [
  'overview',
  'download',
  'guide',
  ...GUIDE_PAGES.filter((page) => page.segment !== GUIDE_ENTRY_PAGE.segment).map(
    (page) => `guide/${page.segment}`,
  ),
] as const;

describe('public sitemap', () => {
  it('lists every canonical public page and no compatibility or duplicate guide address', () => {
    const entries = sitemapEntries();
    const actual = entries.map((entry) => entry.url).sort();
    const expected = routing.locales
      .flatMap((locale) => [
        ...PUBLIC_STATIC_PATHS.map(
          (path) => `${SITE_URL}/${locale}/${path ? `${path}/` : ''}`,
        ),
        ...(CHANGELOG_CONTENT_LOCALES.includes(locale) ? [`${SITE_URL}/${locale}/changelog/`] : []),
      ])
      .sort();

    expect(actual).toEqual(expected);
    for (const locale of routing.locales) {
      expect(actual).not.toContain(
        `${SITE_URL}/${locale}/guide/${GUIDE_ENTRY_PAGE.segment}/`,
      );
      expect(actual).not.toContain(`${SITE_URL}/${locale}/ontology/studio/`);
      expect(actual).not.toContain(`${SITE_URL}/${locale}/ontology/edit/`);
    }
  });

  it('gives the overview, the canonical home, priority 1 and leaves every other page at the default', () => {
    const entries = sitemapEntries();
    const ranked = entries.filter((entry) => entry.priority !== undefined);
    expect(ranked.map((entry) => entry.url).sort()).toEqual(routing.locales.map((locale) => `${SITE_URL}/${locale}/overview/`).sort());
    expect(new Set(ranked.map((entry) => entry.priority))).toEqual(new Set([1]));
    expect(sitemapXml(ranked.slice(0, 1))).toContain('<priority>1.0</priority>');
  });

  it('dates a static page by the last commit to its words, never by the build', () => {
    const before = Date.now();
    const entries = sitemapEntries();
    const staticEntries = entries;

    expect(staticEntries.length).toBeGreaterThan(0);
    const dates = new Set<string>();
    for (const entry of staticEntries) {
      if (entry.lastModified === undefined) continue;
      const at = new Date(entry.lastModified).getTime();
      expect(Number.isNaN(at)).toBe(false);
      expect(at).toBeLessThanOrEqual(before);
      dates.add(String(entry.lastModified));
    }
    // Pages with different sources do not all change in one commit, nor do the chapters of the guide.
    expect(dates.size).toBeGreaterThan(1);
    const chapters = entries.filter((entry) => entry.url.includes('/en/guide/'));
    expect(new Set(chapters.map((entry) => entry.lastModified)).size).toBeGreaterThan(1);
  });

  it('lists one changelog, in its content locale, paired only with x-default', () => {
    const changelogs = (sitemapEntries()).filter((entry) => entry.url.endsWith('/changelog/'));
    expect(changelogs.map((entry) => entry.url)).toEqual([`${SITE_URL}/en/changelog/`]);
    expect(changelogs[0]?.alternates.languages).toEqual({
      en: `${SITE_URL}/en/changelog/`,
      'x-default': `${SITE_URL}/en/changelog/`,
    });
  });

  it('lists all four languages plus x-default, the default one, on every translated entry, and is reciprocal', () => {
    const entries = sitemapEntries().filter((entry) => !entry.url.endsWith('/changelog/'));
    const byUrl = new Map(entries.map((entry) => [entry.url, entry]));
    for (const entry of entries) {
      const languages = entry.alternates.languages;
      expect(Object.keys(languages).sort()).toEqual(['en', 'ja', 'ko', 'x-default', 'zh-Hans']);
      expect(languages['x-default']).toBe(languages.en);
      expect(Object.values(languages)).toContain(entry.url);
      for (const target of Object.values(languages)) {
        const sibling = byUrl.get(target);
        expect(sibling, `${target} is in the sitemap`).toBeDefined();
        expect(sibling?.alternates.languages).toEqual(languages);
      }
    }
  });
});
