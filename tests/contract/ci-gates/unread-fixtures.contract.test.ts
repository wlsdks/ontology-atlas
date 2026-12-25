import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { repositoryFiles } from '../../helpers/repository-files';

/**
 * Blocks an entry of `tests/fixtures/` no source names: a fixture outlives the test that read it,
 * and `knip` follows imports, not a path a test opens.
 */

const ROOT = process.cwd();
const FIXTURES = path.join(ROOT, 'tests/fixtures');

const SOURCE = /\.(?:rs|ts|tsx|mjs|mts|js|json)$/;
/** Fixtures are asked about on their own below; `data` folders hold inputs, not code. */
const NOT_A_READER = /(?:^|\/)(?:data|fixtures)\//;

function sources(directory: string): string[] {
  return repositoryFiles(directory)
    .filter((file) => SOURCE.test(file) && !NOT_A_READER.test(file))
    .map((file) => readFileSync(path.join(ROOT, file), 'utf8'));
}

/** A module fixture is imported without its extension (`@/tests/fixtures/name`). */
const names = (entry: string) => [entry, `fixtures/${entry.replace(/\.(?:ts|tsx|mts)$/, '')}'`];

/** The entries no text names, by the name a path to it holds. O(entries × characters). */
const unread = (entries: readonly string[], texts: readonly string[]) =>
  entries.filter((entry) => !texts.some((text) => names(entry).some((name) => text.includes(name))));

describe('unread fixtures', () => {
  const entries = readdirSync(FIXTURES);
  const fixtureSources = entries.filter((entry) => SOURCE.test(entry)).map((entry) => ({ entry, text: readFileSync(path.join(FIXTURES, entry), 'utf8') }));

  it('every entry of tests/fixtures is named by a test or a script', () => {
    // The tests first: they name nearly every fixture, and the search of a name ends at the first text that holds it.
    const texts = ['tests', 'scripts', 'mcp', 'src', 'src-tauri'].flatMap(sources);
    expect(entries.length, 'no fixture found').toBeGreaterThan(40);
    expect(texts.length, 'no source read').toBeGreaterThan(3000);
    const alone = unread(entries, texts).filter((entry) => !fixtureSources.some((other) => other.entry !== entry && other.text.includes(entry)));
    expect(alone, 'no source names these fixtures; remove them, or write the test that reads them').toEqual([]);
  });

  it('finds an entry nothing names and leaves one a path names', () => {
    expect(unread(['kept.json', 'lone.json'], ["readFileSync('tests/fixtures/kept.json')"])).toEqual(['lone.json']);
    expect(unread(['history.ts', 'lone.ts'], ["import { A } from '@/tests/fixtures/history';"])).toEqual(['lone.ts']);
    expect(unread(['history.ts'], ["import { A } from '@/tests/fixtures/history-old';"])).toEqual(['history.ts']);
  });
});
