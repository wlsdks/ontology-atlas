import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

import { buildBootScript } from './boot-script';
import { detectLocale } from './detect-locale';
import { htmlLangOf, LOCALE_META } from './locales';
import { routing } from './routing';

const STORAGE_KEY = 'ontology-atlas:locale';
const script = buildBootScript({
  htmlLang: Object.fromEntries(routing.locales.map((code) => [code, LOCALE_META[code].htmlLang])),
  defaultLocale: routing.defaultLocale,
  storageKey: STORAGE_KEY,
});

function run({ pathname = '/', hash = '', stored = null, languages = [], isTauri = false }: {
  pathname?: string;
  hash?: string;
  stored?: string | null;
  languages?: string[];
  isTauri?: boolean;
}) {
  const attributes: Record<string, string> = {};
  const replaced: string[] = [];
  const rewritten: string[] = [];
  const documentElement = { lang: '', setAttribute: (name: string, value: string) => (attributes[name] = value) };
  vm.runInNewContext(script, {
    document: { documentElement },
    location: { pathname, hash, search: '', replace: (to: string) => replaced.push(to) },
    history: { replaceState: (_state: unknown, _title: string, to: string) => rewritten.push(to) },
    localStorage: { getItem: (key: string) => (key === STORAGE_KEY ? stored : null) },
    navigator: { languages, language: languages[0] ?? '' },
    window: isTauri ? { isTauri: true } : {},
  });
  return { lang: documentElement.lang, attributes, replaced, rewritten };
}

describe('boot script', () => {
  it('chooses the window language as detectLocale does when the path names none', () => {
    const cases: Array<{ stored: string | null; languages: string[] }> = [
      { stored: null, languages: [] },
      { stored: 'ko', languages: ['en-US'] },
      { stored: 'fr', languages: ['ja-JP', 'en'] },
      { stored: null, languages: ['zh-CN'] },
      { stored: null, languages: ['zh-TW', 'ko'] },
      { stored: null, languages: ['de', 'zh-Hans-CN'] },
    ];
    for (const { stored, languages } of cases) {
      expect(run({ stored, languages }).lang, JSON.stringify({ stored, languages })).toBe(
        htmlLangOf(detectLocale(languages, stored)),
      );
    }
  });

  it('plants the registry html lang for every locale the router serves', () => {
    for (const code of routing.locales) {
      expect(run({ pathname: `/${code}/library/` }).lang, code).toBe(LOCALE_META[code].htmlLang);
    }
  });

  it('lets the path win over the stored choice', () => {
    expect(run({ pathname: '/ja/library/', stored: 'ko' }).lang).toBe('ja');
    expect(run({ pathname: '/zh/', stored: 'ko' }).lang).toBe('zh-Hans');
  });

  it('marks the installed app and sends a plain browser at a language root to the overview page', () => {
    expect(run({ pathname: '/ko/', isTauri: true })).toMatchObject({ attributes: { 'data-shell': 'desktop' }, replaced: [] });
    expect(run({ pathname: '/ko/' }).replaced).toEqual(['/ko/overview/']);
    expect(run({ pathname: '/ko/topology/' }).replaced).toEqual([]);
  });

  it('sends an old section link to the overview section that now holds it, before paint', () => {
    expect(run({ pathname: '/ja/download/', hash: '#faq' }).replaced).toEqual(['/ja/overview/#leaves']);
    expect(run({ pathname: '/ja/download', hash: '#screens' }).replaced).toEqual(['/ja/overview/']);
    expect(run({ pathname: '/ja/download/', hash: '#source' }).replaced).toEqual(['/ja/overview/']);
    expect(run({ pathname: '/ko/overview/', hash: '#faq' }).replaced).toEqual(['#leaves']);
    for (const old of ['#build', '#start', '#loop', '#steps', '#open']) expect(run({ pathname: '/en/overview/', hash: old }).replaced).toEqual(['#map']);
    expect(run({ pathname: '/en/overview/', hash: '#overlap' }).replaced).toEqual(['#same-part']);
    for (const old of ['#refund', '#wait']) expect(run({ pathname: '/en/overview/', hash: old }).replaced).toEqual(['#forYou']);
    expect(run({ pathname: '/en/overview/', hash: '#review' }).replaced).toEqual(['#changes']);
    for (const page of ['overview', 'download']) expect(run({ pathname: `/en/${page}/`, hash: '#teach' }).replaced).toEqual(['/en/guide/organization-folder/']);
    expect(run({ pathname: '/en/overview/', hash: '#source' })).toMatchObject({ replaced: [], rewritten: ['/en/overview/'] });
    expect(run({ pathname: '/en/overview/', hash: '#leaves' })).toMatchObject({ replaced: [], rewritten: [] });
    expect(run({ pathname: '/ja/download/', hash: '#linux' }).replaced).toEqual([]);
    expect(run({ pathname: '/ja/download/' }).replaced).toEqual([]);
    expect(run({ pathname: '/ja/download/', hash: '#faq', isTauri: true }).replaced).toEqual([]);
  });

  it('keeps the redirect on this site when the path begins with two slashes', () => {
    // `//host/ko/` followed as written would leave for `host`; the address stays a path of this site.
    expect(run({ pathname: '//evil.example/ko/' }).replaced).toEqual(['/evil.example/ko/overview/']);
    expect(run({ pathname: '///evil.example/sub/ko' }).replaced).toEqual(['/evil.example/sub/ko/overview/']);
  });
});
