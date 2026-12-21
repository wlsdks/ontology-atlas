import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import READ_ELSEWHERE from './coded-failures-read-elsewhere.json';

/**
 * Every code the app's Rust mints with `coded("…")` or a `code: "…"` field reaches a person in their
 * language: it has a `failures` sentence in every locale, or one entry of
 * `coded-failures-read-elsewhere.json` names who reads it instead. The list fails when an entry
 * outlives its code, duplicates a sentence or names a file that is gone.
 */

const ROOT = process.cwd();
const CRATE = path.join(ROOT, 'src-tauri/src');
const MESSAGES = path.join(ROOT, 'messages');
const LIST = 'tests/contract/messages/coded-failures-read-elsewhere.json';
const OWN_SENTENCE_RULE =
  'A code gets a sentence when it tells the person to do something the screen\'s own failure sentence does not, or when that sentence would be false for it; otherwise list it with that screen as reader.';

type Reader = 'model' | 'screen' | 'background';
interface Entry {
  reader: Reader;
  read: { file: string; sentence?: string }[];
  why: string;
}
const listed: Record<string, Entry> = READ_ELSEWHERE as Record<string, Entry>;

const KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const WITHOUT_COMMENTS = /r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"|'(?:\\.[^']*|[^'\\\n])'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const TEST_ITEM = /#\[cfg\((?:(?:all|any)\()?test\b[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?(?:mod|fn|use|impl|struct|const|static)\b[^{;]*([{;])/;
const MINTED = /(?<![\w.])coded\(\s*"([^"]*)"|\bcode:\s*"([^"]*)"/g;

/** `source` as shipped: no comments, no item built for tests; text in quotes keeps its words. */
function shipped(source: string): string {
  let code = source.replace(WITHOUT_COMMENTS, (found) => (found.startsWith('/') ? '' : found.replace(/[{}]/g, ' ')));
  for (let item = TEST_ITEM.exec(code); item; item = TEST_ITEM.exec(code)) {
    let end = item.index + item[0].length;
    for (let depth = item[1] === '{' ? 1 : 0; depth > 0 && end < code.length; end += 1) {
      depth += code[end] === '{' ? 1 : code[end] === '}' ? -1 : 0;
    }
    code = code.slice(0, item.index) + code.slice(end);
  }
  return code;
}

/** A file a `#[cfg(test)] mod x;` declares, or one under such a module's folder, or a test by name. */
function isTestFile(relative: string): boolean {
  if (/(?:^|\/)(?:tests?|[a-z_]*_tests|test_[a-z_]+)(?:\.rs$|\/)/.test(relative)) return true;
  let name = relative.replace(/\.rs$/, '').replace(/\/mod$/, '');
  while (name.includes('/')) {
    const parent = name.slice(0, name.lastIndexOf('/'));
    const leaf = name.slice(name.lastIndexOf('/') + 1);
    const owner = [`${parent}.rs`, `${parent}/mod.rs`].map((file) => path.join(CRATE, file)).find(existsSync);
    if (owner && new RegExp(`#\\[cfg\\(test\\)\\]\\s*(?:pub(?:\\([a-z]+\\))?\\s+)?mod\\s+${leaf}\\s*;`).test(readFileSync(owner, 'utf8'))) return true;
    name = parent;
  }
  return false;
}

/** Each code the crate's shipped Rust mints, with the files that mint it. */
function mintedCodes(): Map<string, string[]> {
  const minted = new Map<string, string[]>();
  const files = readdirSync(CRATE, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => file.endsWith('.rs') && !isTestFile(file));
  for (const file of files) {
    for (const [, called, field] of shipped(readFileSync(path.join(CRATE, file), 'utf8')).matchAll(MINTED)) {
      const code = called ?? field!;
      const where = `src-tauri/src/${file}`;
      minted.set(code, [...new Set([...(minted.get(code) ?? []), where])]);
    }
  }
  return minted;
}

const locales = readdirSync(MESSAGES, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
const catalogue = (locale: string): Record<string, string> =>
  JSON.parse(readFileSync(path.join(MESSAGES, locale, 'failures.json'), 'utf8')) as Record<string, string>;
const catalogues = new Map(locales.map((locale) => [locale, catalogue(locale)]));

function messageExists(locale: string, key: string): boolean {
  const [namespace, ...rest] = key.split('.');
  const file = path.join(MESSAGES, locale, `${namespace}.json`);
  if (!existsSync(file)) return false;
  let at: unknown = JSON.parse(readFileSync(file, 'utf8'));
  for (const part of rest) at = at && typeof at === 'object' ? (at as Record<string, unknown>)[part] : undefined;
  return typeof at === 'string';
}

const minted = mintedCodes();

describe('every coded failure reaches a person in their language', () => {
  it('reads the crate and every locale, and counts minted as translated plus listed', () => {
    expect(locales).toEqual(expect.arrayContaining(['en', 'ko', 'ja', 'zh']));
    const translated = [...minted.keys()].filter((code) => catalogues.get('en')![code] !== undefined);
    const read = [...minted.keys()].filter((code) => listed[code] !== undefined);
    console.info(`coded failures: ${minted.size} minted, ${translated.length} translated, ${read.length} listed`);
    expect(minted.size, 'the scan found no coded failure in src-tauri/src').toBeGreaterThan(50);
    expect(minted.size).toBe(translated.length + read.length);
  });

  it('mints only kebab-case codes, which the page matches literally', () => {
    const malformed = [...minted].filter(([code]) => !KEBAB.test(code)).map(([code, files]) => `${files.join(', ')}: ${JSON.stringify(code)}`);
    expect(malformed, 'a space, capital or colon in a code breaks its lookup').toEqual([]);
  });

  it('gives each minted code a sentence in every locale, or a reader in the list', () => {
    const missing = [...minted]
      .filter(([code]) => listed[code] === undefined)
      .flatMap(([code, files]) =>
        locales.filter((locale) => catalogues.get(locale)![code] === undefined).map((locale) => `${files.join(', ')}: ${code} has no sentence in messages/${locale}/failures.json`),
      );
    expect(missing, `${OWN_SENTENCE_RULE} The list is ${LIST}.`).toEqual([]);
  });

  it('lists a code only while it is minted, has no sentence, and its readers exist', () => {
    const wrong = Object.entries(listed).flatMap(([code, entry]) => [
      ...(minted.has(code) ? [] : [`${code}: no longer minted in src-tauri/src; remove the entry`]),
      ...(catalogues.get('en')![code] !== undefined ? [`${code}: also has a failures sentence; remove the entry or the sentence`] : []),
      ...(['model', 'screen', 'background'].includes(entry.reader) ? [] : [`${code}: reader ${entry.reader} is not model, screen or background`]),
      ...(entry.read.length > 0 && entry.why.trim() ? [] : [`${code}: names no reading file or no reason`]),
      ...entry.read.flatMap(({ file, sentence }) => [
        ...(existsSync(path.join(ROOT, file)) ? [] : [`${code}: ${file} does not exist`]),
        ...(entry.reader === 'screen' && !sentence ? [`${code}: a screen entry names the sentence its screen shows`] : []),
        ...(sentence ? locales.filter((locale) => !messageExists(locale, sentence)).map((locale) => `${code}: ${sentence} is missing in ${locale}`) : []),
      ]),
    ]);
    expect(wrong, LIST).toEqual([]);
  });

  it('keeps one failures catalogue whose sentences carry no placeholder', () => {
    const problems = locales.flatMap((locale) => [
      ...(existsSync(path.join(MESSAGES, locale, 'nativeErrors.json')) ? [`messages/${locale}/nativeErrors.json: failures is the one catalogue`] : []),
      ...Object.entries(catalogues.get(locale)!)
        .filter(([, sentence]) => sentence.includes('{'))
        .map(([code]) => `messages/${locale}/failures.json: ${code} holds a placeholder, which could carry a path, token or file text`),
    ]);
    expect(problems).toEqual([]);
  });
});
