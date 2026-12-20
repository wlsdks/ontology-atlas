import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Class `sandbox-residue`: Atlas, outside the sandbox, never follows what a fix's command left in a
 * folder it could write. Every read, write, walk or removal there goes through one module,
 * `fix_sandbox::WrittenFolder` (`crates/fix-sandbox/src/written.rs`), which opens each name from the
 * folder's handle and refuses links. Anywhere else in the code that touches a fix, a plain `std::fs`
 * call or a host `git` must say why its place is not one a command writes: a
 * `// sandbox-residue: <why>` comment covers the code below it up to the next blank line.
 */
const RUST = join(process.cwd(), 'src-tauri');
const CHOKE_POINT = 'crates/fix-sandbox/src/written.rs';
const FIX_PLACES = [/^crates\/fix-sandbox\/src\//, /^src\/workarounds\/fix_/, /^src\/acp_terminal/, /^src\/acp\/session\/fix_scope/];
const HOST_ACCESS = /\bfs::[a-z_]+\(|\bFile::(?:open|create)\(|Command::new\("git"\)|\bgit_command\(/;
const MARKER = /\/\/ sandbox-residue: \S/;

function rustFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'target' || entry.name === 'tests' ? [] : rustFiles(path);
    return entry.name.endsWith('.rs') ? [path] : [];
  });
}

const isTest = (path: string) => /(?:^|\/)(?:tests|fixture)\.rs$|\/tests\//.test(path);

/** Production files that touch a fix's places: by module, or by naming the sandbox crate. */
function fixFiles(): string[] {
  return [...rustFiles(join(RUST, 'src')), ...rustFiles(join(RUST, 'crates'))]
    .map((path) => relative(RUST, path).replaceAll('\\', '/'))
    .filter((path) => !isTest(path) && path !== CHOKE_POINT)
    .filter((path) => FIX_PLACES.some((place) => place.test(path)) || readFileSync(join(RUST, path), 'utf8').includes('fix_sandbox::'));
}

/** Each host access in `source` no marker covers, as `line: code`. */
function unmarked(source: string): string[] {
  const found: string[] = [];
  let covered = false;
  source.split('\n').forEach((line, index) => {
    const code = line.trim();
    if (code === '') covered = false;
    if (MARKER.test(code)) covered = true;
    if (code.startsWith('//') || code.startsWith('use ') || !HOST_ACCESS.test(code) || covered) return;
    found.push(`${index + 1}: ${code}`);
  });
  return found;
}

describe('sandbox residue', () => {
  it('reaches a fix\'s written folders only through WrittenFolder, or says why a place is not one', () => {
    const files = fixFiles();
    expect(files.length, 'the scan found no file touching a fix').toBeGreaterThan(10);
    const offenders = files.flatMap((path) => unmarked(readFileSync(join(RUST, path), 'utf8')).map((hit) => `${path}:${hit}`));
    expect(offenders, 'go through fix_sandbox::WrittenFolder, or add `// sandbox-residue: <why>`').toEqual([]);
  });

  it('counts a host access a marker does not cover, and none it does', () => {
    expect(unmarked('let a = std::fs::read(path)?;')).toEqual(['1: let a = std::fs::read(path)?;']);
    expect(unmarked('// sandbox-residue: Atlas\'s own folder.\nlet a = fs::read_dir(root);\nlet b = fs::read(x);')).toEqual([]);
    expect(unmarked('// sandbox-residue: Atlas\'s own folder.\nlet a = fs::read_dir(root);\n\nlet b = fs::read(x);')).toEqual(['4: let b = fs::read(x);']);
  });
});
