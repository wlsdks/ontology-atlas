import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { devNull } from 'node:os';
import { posix } from 'node:path';

import { describe, expect, it } from 'vitest';

import { repositoryFiles } from '../../helpers/repository-files';
/**
 * A file Rust takes in with `include_str!` or `include_bytes!` becomes bytes of the program, so the
 * line ends Git checks it out with are what the program says: Git for Windows checks text out as
 * CRLF under its default `core.autocrlf=true`, and the MCP server's instructions arrived with `\r\n`.
 * Every file a literal `include_str!`/`include_bytes!` path names must have `eol=lf`, which "uses the
 * same line endings in the working directory as in the index" (gitattributes(5), "eol"), or be
 * marked binary (`-text`), which Git never converts at all.
 */

const ROOT = process.cwd();

const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    // A person's own attributes file must not decide the answer.
    env: { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' },
  });

/** Every repository path a literal `include_str!`/`include_bytes!` names, the call split over lines included. */
function embeddedFiles(): string[] {
  const found = new Set<string>();
  for (const file of repositoryFiles('src-tauri/**/*.rs', { tracked: true })) {
    const text = readFileSync(posix.join(ROOT, file), 'utf8');
    for (const match of text.matchAll(/include_(?:str|bytes)!\(\s*"((?:[^"\\]|\\.)*)"\s*\)/g)) {
      found.add(posix.normalize(posix.join(posix.dirname(file), match[1])));
    }
  }
  return [...found].sort();
}

function attribute(name: string, paths: readonly string[]): Map<string, string> {
  const fields = git('check-attr', '-z', name, '--', ...paths).split('\0');
  const values = new Map<string, string>();
  for (let index = 0; index + 2 < fields.length; index += 3) values.set(fields[index], fields[index + 2]);
  return values;
}

describe('every file the Rust code embeds is checked out with LF on Windows too', () => {
  const embedded = embeddedFiles();
  const control = 'src-tauri/crates/mcp-server/unnamed-control.txt';
  const ends = attribute('eol', [...embedded, control]);
  const text = attribute('text', [...embedded, control]);

  it('finds the embedded files, a call split over lines among them, and reads a path no rule names by the global one', () => {
    expect(embedded).toContain('src-tauri/crates/mcp-server/surface/instructions.txt');
    expect(embedded).toContain('tests/fixtures/atlas-temporary-names.json');
    expect(ends.get(control)).toBe('lf');
    expect(text.get(control)).toBe('auto');
  });

  it('pins each one to LF', () => {
    const tracked = new Set(repositoryFiles(embedded, { tracked: true }));
    expect(embedded.filter((file) => !tracked.has(file)), 'an embedded file Git does not track').toEqual([]);
    const unpinned = embedded.filter((file) => ends.get(file) !== 'lf' && text.get(file) !== 'unset');
    expect(unpinned, 'an embedded file neither eol=lf nor binary').toEqual([]);
  });
});
