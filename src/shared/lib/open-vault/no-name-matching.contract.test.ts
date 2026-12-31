import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Rust answers every name search of the open folder (`src-tauri/crates/name-match`). The WebView
 * keeps one copy of the Hangul rule for four callers that are not folder-sized and must answer in the
 * frame that draws: the mark inside a row already listed, the fixed list of settings, the fixed
 * list of the app's own screens, and the person's tasks in Work, which the page holds and no file of
 * the folder names. Any other importer would be a second ranker beside Rust's;
 * `moved-modules.contract.test.ts` keeps the deleted matchers gone.
 */

const repoRoot = join(import.meta.dirname, '..', '..', '..', '..');
const sourceRoot = join(repoRoot, 'src');

const HANGUL_RULE_READERS = [
  'src/shared/lib/search-match/highlight-match.ts',
  'src/widgets/app-settings-menu/model/settings-search.ts',
  'src/widgets/global-search/lib/screen-matches.ts',
  'src/widgets/global-search/lib/task-matches.ts',
];

/** An import, a dynamic `import()` or a re-export of the Hangul rule, by alias or relative path. */
const IMPORTS_HANGUL_RULE = /\b(?:from\s+|import\s*\(\s*)['"](?:@\/shared\/lib\/search-match\/|\.{1,2}\/(?:[\w-]+\/)*)hangul-match['"]/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe('name matching stays in Rust', () => {
  it('lets only the row mark and the searches of settings, screens and tasks read the Hangul rule', () => {
    const readers = sourceFiles(sourceRoot)
      .filter((path) => IMPORTS_HANGUL_RULE.test(readFileSync(path, 'utf8')))
      .map((path) => relative(repoRoot, path).split('\\').join('/'));
    expect(readers.sort()).toEqual(HANGUL_RULE_READERS);
  });
});
