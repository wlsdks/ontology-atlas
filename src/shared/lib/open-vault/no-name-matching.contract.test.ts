import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Rust answers every name search of the open folder (`src-tauri/crates/name-match`). The WebView
 * keeps one copy of the Hangul rule for three callers that are not folder-sized and must answer in the
 * frame that draws: the mark inside a row already listed, the fixed list of settings, and the fixed
 * list of the app's own screens. Any other importer would be a second ranker beside Rust's, and a
 * deleted matcher coming back would be one too.
 */

const repoRoot = join(import.meta.dirname, '..', '..', '..', '..');
const sourceRoot = join(repoRoot, 'src');

const HANGUL_RULE_READERS = new Set([
  'src/shared/lib/search-match/highlight-match.ts',
  'src/widgets/app-settings-menu/model/settings-search.ts',
  'src/widgets/global-search/lib/screen-matches.ts',
]);

const DELETED_MATCHERS = [
  'src/widgets/global-search/lib/match.ts',
  'src/entities/project/lib/match-projects.ts',
  'src/shared/lib/search-match/node-name-match.ts',
  'src/shared/lib/search-match/similar-node-title.ts',
  'src/widgets/docs-vault/lib/tree-query.ts',
];

/** An import or re-export of the Hangul rule, by alias or relative path. */
const IMPORTS_HANGUL_RULE = /\bfrom\s+['"](?:@\/shared\/lib\/search-match\/|\.{1,2}\/(?:[\w-]+\/)*)hangul-match['"]/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('name matching stays in Rust', () => {
  it('lets only the row mark, the settings search and the screen search read the Hangul rule', () => {
    const readers = sourceFiles(sourceRoot)
      .filter((path) => IMPORTS_HANGUL_RULE.test(readFileSync(path, 'utf8')))
      .map((path) => relative(repoRoot, path).split('\\').join('/'));
    expect(readers.filter((path) => !HANGUL_RULE_READERS.has(path))).toEqual([]);
  });

  it('never brings a deleted TypeScript matcher back', () => {
    const returned = DELETED_MATCHERS.filter((path) => existsSync(join(repoRoot, path)));
    expect(returned, 'Rust answers this search now').toEqual([]);
  });
});
