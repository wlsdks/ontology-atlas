import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Strings the CLI prints are English. `pnpm source:language` tokenizes only comments, so this
 * counts Hangul code points in string literals under `cli/src` against a baseline of zero.
 */

const CLI_SOURCE_ROOT = join(process.cwd(), 'cli', 'src');

/**
 * The Korean matcher data that reads Korean documents ships in the Rust document-absorption
 * crate, not in the CLI, so the CLI has no exception.
 */
const KOREAN_MATCHER_SOURCES = ['section_class.rs', 'injection_scan.rs'].map((file) =>
  join(process.cwd(), 'src-tauri', 'crates', 'document-absorption', 'src', file),
);

/** Test names in this repository are Korean by convention; this gate is about printed output. */
const isScannedSource = (name: string) => name.endsWith('.mjs') && !name.endsWith('.test.mjs');

function collectSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectSources(full));
      continue;
    }
    if (isScannedSource(entry)) out.push(full);
  }
  return out;
}

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/u;

describe('what the CLI prints is written in one language', () => {
  it('files that print to the user contain no Hangul', () => {
    const files = collectSources(CLI_SOURCE_ROOT);
    // A silent zero would make this gate pass forever if the walk ever broke.
    expect(files.length).toBeGreaterThan(10);

    const offenders = files
      .map((file) => ({ file, rel: relative(CLI_SOURCE_ROOT, file).replaceAll('\\', '/') }))
      .flatMap(({ file, rel }) =>
        readFileSync(file, 'utf-8')
          .split('\n')
          .map((line, index) => ({ rel, line: index + 1, text: line.trim() }))
          .filter((row) => HANGUL.test(row.text)),
      )
      .map((row) => `${row.rel}:${row.line}  ${row.text.slice(0, 90)}`);

    expect(offenders).toEqual([]);
  });

  it('the Korean matcher data stays in the absorption crate as pattern words only', () => {
    // The CLI scan above cannot see the crate. This pins where the Korean words live and that
    // outside its tests they are only the heading-word lists and the override pattern.
    for (const file of KOREAN_MATCHER_SOURCES) {
      const [production] = readFileSync(file, 'utf-8').split('#[cfg(test)]');
      // rustfmt moves a long constant's value to the line after its name; read the two as one.
      const hangulLines = production.replace(/(_WORDS_KO: &str =)\n\s*/g, '$1 ').split('\n').filter((line) => HANGUL.test(line));
      expect(hangulLines.length, file).toBeGreaterThan(0);
      for (const line of hangulLines) {
        expect(line).toMatch(/_WORDS_KO: &str = "\(|format!\(r"\(/);
      }
    }
  });
});
