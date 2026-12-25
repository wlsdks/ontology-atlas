import { readFileSync } from 'node:fs';
import path from 'node:path';

import { repositoryFiles } from './repository-files';

const isTestFile = (file: string) => /(?:^|\/)(?:tests?|[a-z_]*_tests|test_[a-z_]+)(?:\.rs$|\/)/.test(file);

export const withoutComments = (code: string) => code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');

/** Each Rust file the app and the tool server ship, by its path in `src-tauri`. */
export function shippedRust(): Map<string, string> {
  return new Map(
    repositoryFiles(['src-tauri/src', 'src-tauri/crates/*/src/**'])
      .map((file) => file.slice('src-tauri/'.length))
      .filter((file) => file.endsWith('.rs') && !isTestFile(file))
      .map((file) => [file, readFileSync(path.join(process.cwd(), 'src-tauri', file), 'utf8')] as const),
  );
}

/** Where a module of tests starts inside a file: an item for tests alone, as an import at the head, ends nothing. */
const INLINE_TESTS = /#\[cfg\((?:all\()?test\b[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*mod \w+ \{/;

/** The text of a Rust file before the module of tests it keeps at its end. */
export const beforeInlineTests = (source: string): string => source.split(INLINE_TESTS)[0] ?? '';
