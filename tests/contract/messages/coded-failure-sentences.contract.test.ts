import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { contractFiles } from '../../../scripts/catalogue/contract.mjs';
import { areaCrates } from '../../../scripts/lib/area-crates.mjs';
import { repositoryFiles } from '../../helpers/repository-files';
import { shippedRust } from '../../helpers/shipped-rust';
import READ_ELSEWHERE from './coded-failures-read-elsewhere.json';

/**
 * Every code the app's Rust mints with `coded(…)` or a `code: "…"` field, and every code an
 * operation of the catalogue can fail with (R-ERR-12, R-PAGE-6), reaches a person in their language: it has a `failures` sentence in every locale, or one entry of
 * `coded-failures-read-elsewhere.json` names who reads it instead. The list fails when an entry
 * outlives its code, duplicates a sentence or names a file that is gone. `coded`'s first argument
 * must resolve to literals: a string, a `const` of strings, a same-file `fn` returning
 * `&'static str`, or a `.code` field (counted by its `code: "…"` literals); anything else fails.
 */

const ROOT = process.cwd();
/** The app's sources and those of each crate cut from it. */
const SOURCES = ['src-tauri/src', ...areaCrates(ROOT).map((name) => `src-tauri/crates/${name}/src`)];
const MESSAGES = path.join(ROOT, 'messages');
const LIST = 'tests/contract/messages/coded-failures-read-elsewhere.json';
const OWN_SENTENCE_RULE =
  'A code gets a sentence when it tells the person to do something the screen\'s own failure sentence does not, or when that sentence would be false for it; otherwise list it with that screen as reader.';

type Reader = 'model' | 'screen' | 'background';
interface Entry {
  reader: Reader;
  read: { file: string; sentence?: string }[];
  why: string;
  /** On a code a family covers: the family whose reader defers to this entry's sentence. */
  outside?: string;
}
const listed: Record<string, Entry> = READ_ELSEWHERE as Record<string, Entry>;
/**
 * A key ending in `-*` lists a family: every code with that literal prefix, which one reader matches
 * by the prefix. The prefix is kebab-case and at least five characters; no other pattern exists.
 */
const FAMILY = /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)-\*$/;
const familyOf = (key: string): string | null => (key.endsWith('*') ? `${FAMILY.exec(key)?.[1] ?? '?'}-` : null);
const families = Object.keys(listed).filter((key) => familyOf(key) !== null);
const familyCovering = (code: string): string | undefined => families.find((key) => code.startsWith(familyOf(key)!));
/** The entry a code is read by: its own, else its family's. */
const entryOf = (code: string): Entry | undefined => listed[code] ?? listed[familyCovering(code) ?? ''];

const KEBAB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const WITHOUT_COMMENTS = /r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"|'(?:\\.[^']*|[^'\\\n])'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
/** An item built only for tests: `cfg(test)` or `cfg(all(test, …))`; `cfg(any(test, …))` ships. */
const TEST_ITEM = /#\[cfg\((?:test|all\(test\b[^\]]*)\)\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?(?:mod|fn|use|impl|struct|const|static)\b[^{;]*([{;])/;
const CODED = /(?<![\w.]|fn\s)coded\(/g;
const CODE_FIELD = /\bcode:\s*"([^"]*)"/g;
const CONSTANT = /\bconst\s+([A-Z][A-Z0-9_]*)\s*:\s*&(?:'static\s+)?str\s*=([^;]*);/g;
const STATIC_STR_FN = /\bfn\s+(\w+)\s*\([^)]*\)\s*->\s*&'static\s+str\s*\{/g;
const LITERAL = /"((?:\\[\s\S]|[^"\\])*)"/g;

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

/** A file a `#[cfg(test)] mod x;` declares, or the file beside it includes as its tests, or one under such a module's folder; never by its name alone. */
function isTestFile(sources: string, relative: string): boolean {
  let name = relative.replace(/\.rs$/, '').replace(/\/mod$/, '');
  while (name.includes('/')) {
    const parent = name.slice(0, name.lastIndexOf('/'));
    const leaf = name.slice(name.lastIndexOf('/') + 1);
    const owner = [`${parent}.rs`, `${parent}/mod.rs`].map((file) => path.join(ROOT, sources, file)).find(existsSync);
    if (owner && new RegExp(`#\\[cfg\\(test\\)\\]\\s*(?:pub(?:\\([a-z]+\\))?\\s+)?mod\\s+${leaf}\\s*;`).test(readFileSync(owner, 'utf8'))) return true;
    const beside = path.join(ROOT, sources, `${name.replace(/_tests$/, '')}.rs`);
    if (name.endsWith('_tests') && existsSync(beside) && readFileSync(beside, 'utf8').includes(`#[cfg(test)]\n#[path = "${leaf}.rs"]\nmod tests;`)) return true;
    name = parent;
  }
  return false;
}

const literalsIn = (text: string): string[] => [...text.matchAll(LITERAL)].map(([, literal]) => literal!);

/** The literals of each `&str` constant, by name; a constant built by an `if` holds every branch. */
function constantsOf(code: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const [, name, value] of code.matchAll(CONSTANT)) found.set(name!, [...(found.get(name!) ?? []), ...literalsIn(value!)]);
  return found;
}

/** The literals each `fn … -> &'static str` of a file returns, by name. */
function staticStrFunctionsOf(code: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const head of code.matchAll(STATIC_STR_FN)) {
    let end = head.index + head[0].length;
    for (let depth = 1; depth > 0 && end < code.length; end += 1) depth += code[end] === '{' ? 1 : code[end] === '}' ? -1 : 0;
    found.set(head[1]!, literalsIn(code.slice(head.index + head[0].length, end)));
  }
  return found;
}

/** Each `coded(…)` call's first argument, read up to its top-level comma. */
function codedArguments(code: string): string[] {
  const found: string[] = [];
  for (const call of code.matchAll(CODED)) {
    let end = call.index + call[0].length;
    for (let depth = 0, quoted = false; end < code.length; end += 1) {
      const at = code[end]!;
      if (quoted) {
        if (at === '\\') end += 1;
        else if (at === '"') quoted = false;
      } else if (at === '"') quoted = true;
      else if ('([{'.includes(at)) depth += 1;
      else if (')]}'.includes(at)) depth -= 1;
      else if (at === ',' && depth === 0) break;
      if (depth < 0) break;
    }
    found.push(code.slice(call.index + call[0].length, end).replace(/\s+/g, ' ').trim());
  }
  return found;
}

/**
 * The calls whose code is chosen at run time, each with the literals it can be: kept here, by its
 * file and argument, so a new one fails until it is read and named.
 */
const BUILT_AT_RUN_TIME: { where: string; argument: string; codes: (files: ShippedFile[]) => string[] }[] = [
  {
    // `run_in_own_group` is handed its timeout code by its callers in the same file.
    where: 'src-tauri/crates/git-calls/src/runner.rs',
    argument: 'timeout_code',
    codes: (files) => {
      const runner = files.find(({ where }) => where === 'src-tauri/crates/git-calls/src/runner.rs')!.code;
      return [...runner.matchAll(/(?<!fn )run_in_own_group\([^;]*?"([a-z-]+)"/g)].map(([, code]) => code!);
    },
  },
  {
    // `keyring_failure(code, err)` keeps its caller's code, or says no store answered.
    where: 'src-tauri/crates/model-calls/src/secrets.rs',
    argument: 'code',
    codes: (files) => [
      ...literalsIn(/fn keyring_failure_code[\s\S]*?\n\}/.exec(files.find(({ where }) => where === 'src-tauri/crates/model-calls/src/secrets.rs')!.code)?.[0] ?? ''),
      ...files.flatMap(({ code }) => [...code.matchAll(/\bkeyring_failure\(\s*"([^"]+)"/g)].map(([, found]) => found!)),
    ],
  },
  {
    where: 'src-tauri/crates/vault-screens/src/organization/hand.rs',
    argument: '&format!("organization-hand- ", refusal.code())',
    codes: () => {
      const crate = shipped(readFileSync(path.join(ROOT, 'src-tauri/crates/organization-documents/src/hand_write.rs'), 'utf8'));
      return (staticStrFunctionsOf(crate).get('code') ?? []).map((code) => `organization-hand-${code}`);
    },
  },
  {
    where: 'src-tauri/crates/vault-screens/src/organization/jobs.rs',
    argument: '&format!("organization-job- ", refusal.code())',
    codes: () => {
      const crate = shipped(readFileSync(path.join(ROOT, 'src-tauri/crates/organization-documents/src/rules_file.rs'), 'utf8'));
      return (staticStrFunctionsOf(crate).get('code') ?? []).map((code) => `organization-job-${code}`);
    },
  },
  {
    where: 'src-tauri/crates/granted-vault/src/connectors_change.rs',
    argument: 'code',
    codes: () => staticStrFunctionsOf(shipped(readFileSync(path.join(ROOT, 'src-tauri/crates/vault-records/src/connectors/change.rs'), 'utf8'))).get('code') ?? [],
  },
];

interface ShippedFile {
  where: string;
  code: string;
}

interface Scan {
  minted: Map<string, string[]>;
  /** `file: argument` for each `coded(…)` whose first argument resolves to no literal. */
  unresolved: string[];
}

/** Each code the crate's shipped Rust mints, with the files that mint it. */
function scan(): Scan {
  const files = SOURCES.flatMap((sources) =>
    repositoryFiles([sources])
      .filter((file) => file.endsWith('.rs') && !isTestFile(sources, path.posix.relative(sources, file)))
      .map((file) => ({ where: file, code: shipped(readFileSync(path.join(ROOT, file), 'utf8')) })),
  );
  const everywhere = new Map<string, string[]>();
  for (const { code } of files) for (const [name, values] of constantsOf(code)) everywhere.set(name, [...new Set([...(everywhere.get(name) ?? []), ...values])]);
  const minted = new Map<string, string[]>();
  const unresolved: string[] = [];
  const mint = (code: string, where: string) => minted.set(code, [...new Set([...(minted.get(code) ?? []), where])]);
  for (const { where, code } of files) {
    const own = constantsOf(code);
    const functions = staticStrFunctionsOf(code);
    for (const [, field] of code.matchAll(CODE_FIELD)) mint(field!, where);
    for (const argument of codedArguments(code)) {
      const name = /^&?(?:\w+::)*([A-Z][A-Z0-9_]*)$/.exec(argument)?.[1];
      const called = /^&?[\w.:]*?(\w+)\(\)$/.exec(argument)?.[1];
      const built = BUILT_AT_RUN_TIME.find((entry) => entry.where === where && entry.argument === argument);
      const codes = /^"(?:\\[\s\S]|[^"\\])*"$/.test(argument)
        ? literalsIn(argument)
        : name
          ? (own.get(name) ?? everywhere.get(name) ?? [])
          : called
            ? (functions.get(called) ?? [])
            : built
              ? built.codes(files)
              : // A `.code` field: its values are the `code: "…"` literals counted above.
                /^&?[\w.]+\.code$/.test(argument)
                ? [null]
                : [];
      if (codes.length === 0) unresolved.push(`${where}: coded(${argument}, …)`);
      for (const found of codes) if (found !== null) mint(found, where);
    }
  }
  return { minted, unresolved };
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

/** The code of each failure the page makes itself, beside its `call`. */
const CLIENT = 'src/shared/lib/atlas-client/call.ts';

const CONTRACTS = contractFiles(ROOT);
const FEATURES = 'src/features/';

/** The codes of a feature that can leave whole stand with their sentence in its own words, so they leave with it. */
function untoldByFeatures(contracts: typeof CONTRACTS, wordsOf: (folder: string, locale: string) => Record<string, Record<string, unknown> | undefined>): string[] {
  return contracts.filter(({ file }) => file.startsWith(FEATURES)).flatMap(({ file, operations }) => {
    const codes = new Set(operations.flatMap((operation) => operation.codes as string[]));
    const folder = path.posix.dirname(file);
    return locales.flatMap((locale) => {
      const told = wordsOf(folder, locale).failures ?? {};
      return [
        // A code of the app's own, as a folder that was not granted, has the app's sentence.
        ...[...codes].filter((code) => typeof told[code] !== 'string' && catalogues.get(locale)![code] === undefined).map((code) => `[R-ERR-12] code \`${code}\` of ${file} has no sentence in ${locale}: add \`failures.${code}\` to ${folder}/messages/${locale}/`),
        ...Object.keys(told).filter((code) => !codes.has(code)).map((code) => `[R-PAGE-6] \`failures.${code}\` in ${folder}/messages/${locale}/ is the code of no failure: delete it`),
      ];
    });
  });
}

function wordsOfFeature(folder: string, locale: string) {
  const own = path.join(ROOT, folder, 'messages', locale);
  const [file] = existsSync(own) ? readdirSync(own) : [];
  return file ? JSON.parse(readFileSync(path.join(own, file), 'utf8')) : {};
}

/** What can answer an ask of the catalogue: the codes of each operation, of the door before any of them, and of the page. */
function catalogueCodes(): [code: string, where: string][] {
  const files = CONTRACTS.filter(({ file }) => !file.startsWith(FEATURES));
  const operations = files.flatMap((file) => file.operations);
  return [
    ...operations.flatMap(({ name, codes }) => codes.map((code: string): [string, string] => [code, `the operation ${name}`])),
    ...files.flatMap((file) => file.doorCodes.map((code: string): [string, string] => [code, 'every operation'])),
    ...[...readFileSync(path.join(ROOT, CLIENT), 'utf8').matchAll(/\bcode: '([^']+)'/g)].map(([, code]): [string, string] => [code!, CLIENT]),
  ];
}

const { minted, unresolved } = scan();
const ofTheCatalogue = catalogueCodes();
for (const [code, where] of ofTheCatalogue) minted.set(code, [...new Set([...(minted.get(code) ?? []), where])]);

/**
 * Every kebab-case word in quotes in the shipped Rust and the page's shipped source: a code minted in
 * a way the scan above does not follow, and one the page mints or matches, is among them.
 */
const quotedInTheSource = new Set(
  [
    ...shippedRust().values(),
    ...repositoryFiles(['src/**'])
      .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|spec)\.tsx?$/.test(file))
      .map((file) => readFileSync(path.join(ROOT, file), 'utf8')),
  ].flatMap((source) => [...source.matchAll(/(['"`])([a-z][a-z0-9-]*)\1/g)].map(([, , word]) => word!)),
);

describe('every coded failure reaches a person in their language', () => {
  it('reads the crate and every locale, and counts minted as translated plus listed', () => {
    expect(locales).toEqual(expect.arrayContaining(['en', 'ko', 'ja', 'zh']));
    const translated = [...minted.keys()].filter((code) => catalogues.get('en')![code] !== undefined);
    const read = [...minted.keys()].filter((code) => catalogues.get('en')![code] === undefined && entryOf(code) !== undefined);
    console.info(`coded failures: ${minted.size} minted, ${translated.length} translated, ${read.length} listed`);
    expect(minted.size, 'the scan found no coded failure in src-tauri/src').toBeGreaterThan(50);
    expect(minted.size).toBe(translated.length + read.length);
  });

  it('reads the codes of the catalogue', () => {
    const codes = new Set(ofTheCatalogue.map(([code]) => code));
    expect([...codes], 'an operation, the door or the page lost its codes').toEqual(expect.arrayContaining(['sent-log-changed', 'deadline-passed', 'bridge-broken']));
  });

  it('keeps no sentence that no code uses', () => {
    const unused = locales.flatMap((locale) =>
      Object.keys(catalogues.get(locale)!)
        .filter((code) => !minted.has(code) && !quotedInTheSource.has(code))
        .map((code) => `[R-PAGE-6] \`failures.${code}\` in messages/${locale}/failures.json is the code of no failure: delete it`),
    );
    expect(unused).toEqual([]);
  });

  it('resolves the code of every coded(…) to literals', () => {
    expect(unresolved, 'a code built at run time passes this gate unseen; mint it from a literal or a const, or name it in BUILT_AT_RUN_TIME').toEqual([]);
    const gone = BUILT_AT_RUN_TIME.filter(({ where, argument }) => !codedArguments(shipped(readFileSync(path.join(ROOT, where), 'utf8'))).includes(argument));
    expect(gone.map(({ where, argument }) => `${where}: coded(${argument}, …) is gone; remove its entry`)).toEqual([]);
  });

  it('mints only kebab-case codes, which the page matches literally', () => {
    const malformed = [...minted].filter(([code]) => !KEBAB.test(code)).map(([code, files]) => `${files.join(', ')}: ${JSON.stringify(code)}`);
    expect(malformed, '[R-NAME-7] a code is kebab-case: a space, capital or colon in it breaks its lookup').toEqual([]);
  });

  it('gives each minted code a sentence in every locale, or a reader in the list', () => {
    const missing = [...minted]
      .filter(([code]) => entryOf(code) === undefined)
      .flatMap(([code, files]) =>
        locales.filter((locale) => catalogues.get(locale)![code] === undefined).map((locale) => `[R-ERR-12] code \`${code}\` of ${files.join(', ')} has no sentence in ${locale}: add \`failures.${code}\` to messages/${locale}/failures.json`),
      );
    expect(missing, `${OWN_SENTENCE_RULE} The list is ${LIST}.`).toEqual([]);
  });

  it('gives each code of a feature a sentence in its own words', () => {
    expect(untoldByFeatures(CONTRACTS, wordsOfFeature)).toEqual([]);
    const lamp = [{ file: 'src/features/planted-lamp/contract.ts', operations: [{ codes: ['lamp-is-out', 'vault-root-not-granted'] }] }] as unknown as typeof CONTRACTS;
    expect(untoldByFeatures(lamp, (_, locale) => (locale === 'en' ? { failures: { 'lamp-is-lost': 'The lamp is lost.' } } : { failures: { 'lamp-is-out': 'x' } }))).toEqual([
      expect.stringMatching(/^\[R-ERR-12\] code `lamp-is-out` .* no sentence in en/),
      expect.stringMatching(/^\[R-PAGE-6\] `failures\.lamp-is-lost`/),
    ]);
  });

  it('lists a family only by a literal prefix that some minted codes have, and none of them twice', () => {
    for (const key of families) console.info(`${key} covers ${[...minted.keys()].filter((code) => code.startsWith(familyOf(key)!)).length} minted codes`);
    const wrong = families.flatMap((key) => {
      const prefix = familyOf(key)!;
      const members = [...minted.keys()].filter((code) => code.startsWith(prefix));
      return [
        ...(FAMILY.test(key) && prefix.length >= 6 ? [] : [`${key}: a family is a kebab-case prefix of five or more characters, then -*`]),
        ...(members.length > 0 ? [] : [`${key}: no minted code has this prefix; remove the entry`]),
        ...members.flatMap((code) => [
          ...(catalogues.get('en')![code] !== undefined ? [`${code}: has a failures sentence and is in ${key}; list it on its own with outside: "${key}"`] : []),
          ...(listed[code] !== undefined && listed[code].outside !== key ? [`${code}: listed on its own inside ${key}; say outside: "${key}" and why its reader defers`] : []),
        ]),
      ];
    });
    const strayOutside = Object.entries(listed)
      .filter(([code, entry]) => entry.outside !== undefined && familyCovering(code) !== entry.outside)
      .map(([code, entry]) => `${code}: outside names ${entry.outside}, which does not cover it`);
    expect([...wrong, ...strayOutside], LIST).toEqual([]);
  });

  it('lists a code only while it is minted, has no sentence, and its readers exist', () => {
    const wrong = Object.entries(listed).flatMap(([code, entry]) => [
      ...(familyOf(code) === null
        ? [
            ...(minted.has(code) ? [] : [`${code}: no longer minted in src-tauri/src nor in the catalogue; remove the entry`]),
            ...(catalogues.get('en')![code] !== undefined ? [`${code}: also has a failures sentence; remove the entry or the sentence`] : []),
          ]
        : []),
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
