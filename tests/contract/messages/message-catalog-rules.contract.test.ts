import { describe, expect, it } from 'vitest';

import { listLocales } from '../../../scripts/i18n/build-messages.mjs';
import { checkEntry, checkLocale, SCRIPT_RULES } from '../../../scripts/i18n/check-translation-coverage.mjs';
import { KEEP_TERMS, keepTermsIn } from '../../../scripts/lib/i18n/keep-terms.mjs';

/** Script purity, codes in sentences, keep-terms, arguments and plural categories, read from one catalog pass per locale. */

const locales = listLocales();
const translated = locales.filter((locale) => locale !== 'en');
const INJECTED = ['ko', 'ja', 'zh'];

type CatalogCheck = { checked: number; errors: { rule: string; key: string; message: string }[] };
const checks = new Map<string, CatalogCheck>();
const checkOnce = (locale: string): CatalogCheck => {
  if (!checks.has(locale)) checks.set(locale, checkLocale(locale) as CatalogCheck);
  return checks.get(locale)!;
};
const offenders = (locale: string, rule: string) =>
  checkOnce(locale).errors.filter((error) => error.rule === rule).map((error) => `${error.key}: ${error.message}`);

const entryErrors = (rule: string, locale: string, text: string, reference?: string, key = 'probe.sentence') =>
  checkEntry({ locale, key, text, reference }).errors.filter((error) => error.rule === rule);

describe('the catalog is read', () => {
  it('every locale has a script column and en and ko hold the catalog', () => {
    expect(locales).toContain('en');
    expect(locales).toContain('ko');
    expect(checkOnce('en').checked).toBeGreaterThan(2000);
    expect(checkOnce('ko').checked).toBeGreaterThan(2000);
    for (const locale of locales) expect(Object.keys(SCRIPT_RULES), locale).toContain(locale);
  });
});

describe.each(locales)('%s catalog', (locale) => {
  it('has no foreign script', () => {
    expect(offenders(locale, 'script')).toEqual([]);
  });

  it('prints no code in a sentence', () => {
    expect(offenders(locale, 'code')).toEqual([]);
  });

  it('uses only branches its plural rules reach', () => {
    expect(offenders(locale, 'plural')).toEqual([]);
  });
});

describe.each(translated)('%s catalog against en', (locale) => {
  it('keeps every keep-term its en string has', () => {
    expect(offenders(locale, 'keep-terms')).toEqual([]);
  });

  it('keeps every argument and tag of en', () => {
    expect(offenders(locale, 'arguments')).toEqual([]);
  });
});

describe('catalog script purity', () => {
  const scriptErrors = (locale: string, text: string, key?: string) => entryErrors('script', locale, text, undefined, key);

  it('en: Hangul, Han and kana are caught', () => {
    expect(scriptErrors('en', 'Open 열기')).toHaveLength(1);
    expect(scriptErrors('en', 'Open 開')).toHaveLength(1);
    expect(scriptErrors('en', 'Open ひらく')).toHaveLength(1);
  });

  it('ko: kana and Han are caught', () => {
    expect(scriptErrors('ko', '열기 ひらく')).toHaveLength(1);
    expect(scriptErrors('ko', '열기 開')).toHaveLength(1);
    expect(scriptErrors('ko', '열기')).toEqual([]);
  });

  it('ja: Hangul and Simplified-only characters are caught, shared kanji are not', () => {
    expect(scriptErrors('ja', '開く 열기')).toHaveLength(1);
    expect(scriptErrors('ja', '这个')).toHaveLength(1);
    expect(scriptErrors('ja', '接続と検索')).toEqual([]);
  });

  it('zh: Hangul, kana, the prolonged sound mark and Japanese-only characters are caught', () => {
    expect(scriptErrors('zh', '打开 열기')).toHaveLength(1);
    expect(scriptErrors('zh', '打开 ひらく')).toHaveLength(1);
    expect(scriptErrors('zh', '文件ー')).toHaveLength(1);
    expect(scriptErrors('zh', '接続')).toHaveLength(1);
    expect(scriptErrors('zh', '连接和搜索')).toEqual([]);
  });

  it('language names under locale. are exempt', () => {
    expect(scriptErrors('en', '한국어', 'locale.korean')).toEqual([]);
    expect(scriptErrors('en', '한국어', 'settings.korean')).toHaveLength(1);
  });

  it('a locale with no script column fails', () => {
    expect(scriptErrors('fr', 'Ouvrir')).toHaveLength(1);
  });
});

describe('a code in a sentence', () => {
  const codeErrors = (locale: string, text: string) => entryErrors('code', locale, text);

  it.each([
    ['en', 'Search could not run ({code}). Your files are unchanged.'],
    ['ko', '검색하지 못했어요 ({code})'],
    ['ja', '検索できませんでした：{errorCode}。'],
    ['zh', '无法搜索（{code}）'],
  ])('%s: is caught', (locale, text) => {
    expect(codeErrors(locale, text)).toHaveLength(1);
  });

  it('a label that names a code, a count of code and a branch chosen by a code are not', () => {
    expect(codeErrors('en', 'Code: {code}')).toEqual([]);
    expect(codeErrors('en', 'doc {doc} · code {code}')).toEqual([]);
    expect(codeErrors('en', '{code, select, gone {The file is gone.} other {Try again.}}')).toEqual([]);
  });
});

describe('message keep-terms', () => {
  const keepErrors = (locale: string, text: string, reference: string) => entryErrors('keep-terms', locale, text, reference);

  it('the list is read and matches whole words', () => {
    expect(KEEP_TERMS).toContain('MCP');
    expect(keepTermsIn('Connect MCP to Git')).toEqual(['MCP', 'Git']);
    expect(keepTermsIn('Open GitHub')).toEqual(['GitHub']);
  });

  it.each(INJECTED)('%s: removing a keep-term is caught', (locale) => {
    expect(keepErrors(locale, '연결', 'Connect MCP')).toHaveLength(1);
    expect(keepErrors(locale, 'MCP 연결', 'Connect MCP')).toEqual([]);
  });

  it('Git inside GitHub does not count as Git', () => {
    expect(keepErrors('ja', 'GitHub', 'GitHub')).toEqual([]);
    expect(keepErrors('ja', '開く', 'Open GitHub')).toHaveLength(1);
  });

  it('only ko may write Markdown in its own script', () => {
    expect(keepErrors('ko', '마크다운', 'Markdown')).toEqual([]);
    expect(keepErrors('ja', 'マークダウン', 'Markdown')).toHaveLength(1);
    expect(keepErrors('zh', '标记文本', 'Markdown')).toHaveLength(1);
  });

  it('a keep-term in a code span is not required', () => {
    expect(keepErrors('ja', '`MCP`', 'Run `MCP`')).toEqual([]);
  });
});

describe('message arguments', () => {
  const argumentErrors = (locale: string, text: string, reference: string) => entryErrors('arguments', locale, text, reference);

  it('the catalog has locales to compare', () => {
    expect(translated).toContain('ko');
  });

  it.each(INJECTED)('%s: a dropped argument is caught', (locale) => {
    expect(argumentErrors(locale, 'files', 'Delete {count} files')).toHaveLength(1);
  });

  it.each(INJECTED)('%s: an argument en does not have is caught', (locale) => {
    expect(argumentErrors(locale, '{count} {other}', 'Delete {count}')).toHaveLength(1);
  });

  it.each(INJECTED)('%s: a selector-only argument may be dropped', (locale) => {
    expect(argumentErrors(locale, '{n}', '{count, plural, one {# file} other {# files}} in {n}')).toEqual([]);
  });

  it.each(INJECTED)('%s: tags must match as a multiset', (locale) => {
    expect(argumentErrors(locale, '<b>a</b><b>b</b>', '<b>a</b>')).toHaveLength(1);
    expect(argumentErrors(locale, '<b>a</b>', '<b>a</b>')).toEqual([]);
  });

  it('only ko may add the particle helpers', () => {
    expect(argumentErrors('ko', '{name}{josa}', '{name}')).toEqual([]);
    expect(argumentErrors('ja', '{name}{josa}', '{name}')).toHaveLength(1);
    expect(argumentErrors('zh', '{name}{josa}', '{name}')).toHaveLength(1);
  });
});

describe('message plural categories', () => {
  const pluralErrors = (locale: string, text: string) => entryErrors('plural', locale, text);

  it.each(INJECTED)('%s: a one branch is caught', (locale) => {
    expect(pluralErrors(locale, '{n, plural, one {# a} other {# b}}')).toHaveLength(1);
  });

  it.each(INJECTED)('%s: other and exact branches are allowed', (locale) => {
    expect(pluralErrors(locale, '{n, plural, =0 {none} =1 {single} other {# b}}')).toEqual([]);
  });

  it.each(['en', ...INJECTED])('%s: a missing other branch is caught', (locale) => {
    expect(pluralErrors(locale, '{n, plural, =0 {none}}')).toHaveLength(1);
  });

  it('a locale with more categories keeps them', () => {
    expect(pluralErrors('en', '{n, plural, one {# a} other {# b}}')).toEqual([]);
    expect(pluralErrors('en', '{n, plural, few {# a} other {# b}}')).toHaveLength(1);
    expect(pluralErrors('ru', '{n, plural, one {# a} few {# b} many {# c} other {# d}}')).toEqual([]);
  });
});
