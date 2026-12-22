import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Only the page's transport may take the mint that makes the person's `Caller`. The mint is given
 * once for each process, so code that ran earlier could take it and call as the person. The crate
 * that defines it names it; every other shipped file that does is refused, whatever it calls it.
 */
const WORKSPACE = path.join(process.cwd(), 'src-tauri');
const TAKES_IT = 'src/transports/page.rs';
const DEFINES_IT = ['crates/act-door/src/caller.rs', 'crates/act-door/src/lib.rs'];

const isTestFile = (file: string) => /(?:^|\/)(?:tests?|[a-z_]*_tests|test_[a-z_]+)(?:\.rs$|\/)/.test(file);
const withoutComments = (code: string) => code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');

function shippedRust(): Map<string, string> {
  const crates = readdirSync(path.join(WORKSPACE, 'crates')).map((crate) => `crates/${crate}/src`);
  return new Map(
    ['src', ...crates].flatMap((folder) =>
      readdirSync(path.join(WORKSPACE, folder), { recursive: true, encoding: 'utf8' })
        .map((file) => `${folder}/${file.split(path.sep).join('/')}`)
        .filter((file) => file.endsWith('.rs') && !isTestFile(file))
        .map((file) => [file, readFileSync(path.join(WORKSPACE, file), 'utf8')] as const),
    ),
  );
}

/** What is wrong with who names or takes the mint in `files`. */
function offences(files: ReadonlyMap<string, string>): string[] {
  const found: string[] = [];
  let taken = 0;
  for (const [file, source] of files) {
    const code = withoutComments(source);
    if (!/\bPageMint\b/.test(code)) continue;
    if (file === TAKES_IT) taken += [...code.matchAll(/\bPageMint\s*::\s*take\b/g)].length;
    else if (!DEFINES_IT.includes(file) || /\bPageMint\s*::\s*take\b/.test(code)) found.push(`${file} names PageMint`);
  }
  if (taken !== 1) found.push(`${TAKES_IT} takes the mint ${taken} times`);
  return found.sort();
}

describe('the page mint', () => {
  const files = shippedRust();

  it('is named by the page transport alone, which takes it once', () => {
    expect(files.size, 'no Rust file read').toBeGreaterThan(500);
    for (const file of [TAKES_IT, ...DEFINES_IT]) expect(files.has(file), `${file} was not read`).toBe(true);
    expect(offences(files), 'only the page says a call is the person\'s: take a caller from your own transport').toEqual([]);
  });

  it.each([
    ['another module of the app', 'src/llm.rs', 'let mint = act_door::PageMint::take();'],
    ['a crate that links act-door', 'crates/vault-edit/src/lib.rs', 'use act_door::PageMint;\nfn f() { PageMint::take(); }'],
    ['a file that renames it', 'src/llm.rs', 'use act_door::PageMint as Mint;\nfn f() { Mint::take(); }'],
    ['the crate that defines it', 'crates/act-door/src/lib.rs', 'pub use caller::PageMint;\nfn f() { PageMint::take(); }'],
  ])('refuses a second caller in %s', (_, file, source) => {
    expect(offences(new Map([...files, [file, source]]))).toEqual([`${file} names PageMint`]);
  });

  it('refuses a second take in the transport, and a transport that takes none', () => {
    const page = files.get(TAKES_IT) ?? '';
    expect(offences(new Map([...files, [TAKES_IT, `${page}\nfn again() { PageMint::take(); }`]]))).toEqual([`${TAKES_IT} takes the mint 2 times`]);
    expect(offences(new Map([...files, [TAKES_IT, '']]))).toEqual([`${TAKES_IT} takes the mint 0 times`]);
  });
});
