import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The app crate holds `unsafe` code only under `src-tauri/src/system_calls/`: the system calls
 * no safe wrapper in the standard library or in a crate the app already links can make, one
 * module per platform. Everywhere else a file, process or descriptor call goes through `rustix`,
 * `std` or the typed `objc2` crates, so a new `unsafe` outside that folder is a regression even
 * when it carries a `SAFETY:` comment.
 */

const ROOT = process.cwd();
const APP_SOURCE = join(ROOT, 'src-tauri', 'src');
const ALLOWED = 'src-tauri/src/system_calls/';

function rustFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return rustFiles(path);
    return entry.name.endsWith('.rs') ? [path] : [];
  });
}

/** Code with comments, string and character literals blanked, so only real tokens remain. */
function codeOnly(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(?<![\w])b?r(#*)"[\s\S]*?"\1/g, '""')
    .replace(/'(?:\\.|[^'\\\n])'/g, "' '")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/\/\/[^\n]*/g, '');
}

/** `unsafe { .. }`, `unsafe fn`, `unsafe impl`, `unsafe trait`, `unsafe extern` and `#[unsafe(..)]`. */
function unsafeSites(text: string): number {
  return [...codeOnly(text).matchAll(/\bunsafe\s*(?:\{|fn\b|impl\b|trait\b|extern\b|\()/g)].length;
}

function sitesByFile(): Map<string, number> {
  const sites = new Map<string, number>();
  for (const file of rustFiles(APP_SOURCE)) {
    const count = unsafeSites(readFileSync(file, 'utf8'));
    if (count > 0) sites.set(relative(ROOT, file).split(sep).join(posix.sep), count);
  }
  return sites;
}

describe('the app crate keeps unsafe code inside system_calls', () => {
  const sites = sitesByFile();

  it('reads real sites and ignores the word in comments and text', () => {
    expect(unsafeSites('let x = unsafe { f() };\nunsafe fn g() {}\n#[unsafe(no_mangle)]')).toBe(3);
    expect(unsafeSites('// unsafe { f() }\nlet s = "unsafe { }";\n/* unsafe impl X {} */')).toBe(0);
    const inside = [...sites].filter(([file]) => file.startsWith(ALLOWED));
    expect(inside.length, 'the allowed folder is scanned').toBeGreaterThan(0);
  });

  it('finds none outside it', () => {
    const outside = Object.fromEntries([...sites].filter(([file]) => !file.startsWith(ALLOWED)));
    expect(outside).toEqual({});
  });
});
