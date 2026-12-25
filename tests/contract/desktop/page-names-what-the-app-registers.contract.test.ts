import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { areaCrates } from '../../../scripts/lib/area-crates.mjs';
import { repositoryFiles } from '../../helpers/repository-files';

/**
 * The page calls Rust by a name and hears it by a name, and each side writes that name itself. A name
 * only one side changed compiles, lints and stays silent: the call is refused, or the event never comes.
 */

const ROOT = process.cwd();
/** The app's sources and those of each crate cut from it. */
const APP = ['src-tauri/src', ...areaCrates(ROOT).map((name) => `src-tauri/crates/${name}/src`)];
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const page = repositoryFiles(['src'])
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
  .map((file) => ({ file, source: read(file) }));

/** Each name with the first file that uses it, so a failure points somewhere. */
function firstUse(found: Iterable<readonly [name: string, file: string]>): Map<string, string> {
  const names = new Map<string, string>();
  for (const [name, file] of found) if (!names.has(name)) names.set(name, file);
  return names;
}

describe('the names the page and the app share', () => {
  it('every command a bridge calls is one the app registers or an operation it answers', () => {
    const handlers = /generate_handler!\[([\s\S]*?)\]\)/.exec(read('src-tauri/src/lib.rs'))?.[1] ?? '';
    const commands = [...handlers.replace(/\/\/.*|#\[[^\]]*\]/g, '').matchAll(/(\w+)\s*(?:,|$)/gm)].map((match) => match[1]);
    // An operation answers under its own name; `structure_rules` holds that the catalogue lists each one.
    const operations = repositoryFiles(APP)
      .filter((file) => /\/operations\/\w+\.rs$/.test(file))
      .flatMap((file) => [...read(file).matchAll(/^ +const NAME: &'static str = "(\w+)";/gm)].map((match) => match[1]));
    expect(operations.length, 'found no operation, so the scan is broken').toBeGreaterThan(5);
    const registered = new Set([...commands, ...operations]);
    // A bridge calls `invoke`, or a wrapper of its own around it, with the command as the first argument.
    const called = firstUse(
      page
        .filter(({ source }) => /\binvoke\b/.test(source))
        .flatMap(({ file, source }) =>
          [...source.matchAll(/\b\w+(?:<[^()]*?>)?\(\s*['"]([a-z][a-z0-9]*(?:_[a-z0-9]+)+)['"]/g)].map((match) => [match[1], file] as const),
        ),
    );
    expect(called.size, 'found almost no command call, so the scan is broken').toBeGreaterThan(200);
    expect([...called].filter(([name]) => !registered.has(name))).toEqual([]);
  });

  it('every event the page listens for is one the app sends', () => {
    const rust = repositoryFiles(APP).filter((file) => file.endsWith('.rs')).map(read);
    const constants = new Map(rust.flatMap((source) => [...source.matchAll(/const (\w+): &str =\s*"([^"]+)"/g)].map((match) => [match[1], match[2]] as const)));
    const sent = new Set(
      rust.flatMap((source) =>
        [...source.matchAll(/\.emit(?:_to\(\s*\w+\s*,|\()\s*(?:"([^"]+)"|([A-Z][A-Z_]+))/g)].map((match) => match[1] ?? constants.get(match[2]) ?? match[2]),
      ),
    );
    const heard = firstUse(
      page.flatMap(({ file, source }) =>
        [...source.matchAll(/(?<!function )\blisten(?:<[^()]*?>)?\(\s*(?:['"]([^'"]+)['"]|([A-Z][A-Z_]+))/g)].map(
          (match) => [match[1] ?? new RegExp(`const ${match[2]} = ['"]([^'"]+)['"]`).exec(source)?.[1] ?? match[2], file] as const,
        ),
      ),
    );
    expect(heard.size, 'found almost no listener, so the scan is broken').toBeGreaterThan(5);
    expect([...heard].filter(([name]) => !sent.has(name))).toEqual([]);
  });
});
