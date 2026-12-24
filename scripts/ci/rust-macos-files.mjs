/**
 * The Rust files only macOS compiles: a module declared under `#[cfg(target_os = "macos")]`, with
 * everything in its folder, and a file that opens with `#![cfg(target_os = "macos")]`. No Linux or
 * Windows job compiles such a file, so a change of one waits for macOS (`rust-impact.mjs`). A file
 * that was deleted is not seen here; the change of the `mod` line that named it is macOS code in a
 * shared file, which the hourly run checks.
 */
import path from 'node:path';

const MACOS = /^target_os\s*=\s*"macos"$/;

/** The arguments of a `cfg` list, split at the commas outside any bracket. */
function argumentsOf(list) {
  const found = [''];
  let depth = 0;
  for (const char of list) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) found.push('');
    else found[found.length - 1] += char;
  }
  return found.map((entry) => entry.trim()).filter(Boolean);
}

/** Whether a `cfg` condition can hold on macOS alone: macOS itself, or an `all` that names it. */
export function onlyOnMacos(condition) {
  const text = condition.trim();
  if (MACOS.test(text)) return true;
  const all = /^all\(([\s\S]*)\)$/.exec(text);
  return Boolean(all) && argumentsOf(all[1]).some(onlyOnMacos);
}

const OPENS_WITH = /^\s*#!\[cfg\(([\s\S]*?)\)\]\s*$/gm;
/** `#[cfg(...)]`, any other attributes, then `mod name;`. */
const MODULE = /^[ \t]*((?:#\[[^\n]*\]\s*)+)(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/gm;
const ROOT_FILE = /^(?:mod|lib|main)\.rs$/;

/**
 * `files` is `[{ file, text }]` with paths from the repository root; returns whether a path is macOS's
 * alone.
 */
export function macosOnlyRust(files) {
  const alone = new Set();
  const folders = [];
  for (const { file, text } of files) {
    if ([...text.matchAll(OPENS_WITH)].some(([, condition]) => onlyOnMacos(condition))) alone.add(file);
    const base = path.posix.basename(file);
    const home = ROOT_FILE.test(base) ? path.posix.dirname(file) : file.replace(/\.rs$/, '');
    for (const [, attributes, name] of text.matchAll(MODULE)) {
      const conditions = [...attributes.matchAll(/#\[cfg\((.*)\)\]/g)].map(([, condition]) => condition);
      if (!conditions.some(onlyOnMacos)) continue;
      alone.add(`${home}/${name}.rs`);
      folders.push(`${home}/${name}/`);
    }
  }
  return (file) => alone.has(file) || folders.some((folder) => file.startsWith(folder));
}
