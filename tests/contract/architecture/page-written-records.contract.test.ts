import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The page writes some records of the vault's `.ontology-atlas/` itself, through a Rust command that
 * saves whatever path it names, so `app_files_inventory.rs` cannot see which. This holds the page's
 * half of `src-tauri/app-files.toml` (R-PERS-1): each page file that opens the folder to write owns a
 * line, names no other data file, and each line's owner still writes it.
 */
const LIST = 'src-tauri/app-files.toml';
const UNLISTED =
  '[R-PERS-1] this path is not in app-files.toml: add its line with an owner and a kind: record, derived, log or scratch';
/** Where the calls below are defined. */
const DEFINES_THEM = /^src\/(?:shared\/lib\/vault-folder\/|features\/library\/lib\/wiki\/write-wiki-file\.ts$)/;
const OPENS_TO_WRITE = /\b(?:openAppRecordFile|openSharedSidecarFile|openVaultSidecar|writeAppRecord)\(|\bkeepCopy\([^)]*\.ontology-atlas/;
const DATA_FILE = /['"`/]([\w.-]+\.jsonl?)['"`]/g;

interface Line {
  path: string;
  owner: string;
}

function pageLines(list: string): Line[] {
  const value = (block: string, key: string) => new RegExp(`^${key} = "([^"]*)"$`, 'm').exec(block)?.[1] ?? '';
  return list
    .split(/^\[\[file\]\]$/m)
    .slice(1)
    .map((block) => ({ path: value(block, 'path'), owner: value(block, 'owner') }))
    .filter((line) => line.owner.startsWith('src/'));
}

function pageSource(): Map<string, string> {
  return new Map(
    readdirSync(path.join(process.cwd(), 'src'), { recursive: true, encoding: 'utf8' })
      .map((file) => `src/${file.split(path.sep).join('/')}`)
      .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|spec)\.tsx?$/.test(file))
      .map((file) => [file, readFileSync(path.join(process.cwd(), file), 'utf8')] as const),
  );
}

function offences(files: ReadonlyMap<string, string>, lines: readonly Line[]): string[] {
  const found: string[] = [];
  const listed = new Set(lines.map((line) => line.path));
  const writers = [...files].filter(([file, source]) => !DEFINES_THEM.test(file) && OPENS_TO_WRITE.test(source));
  for (const [file, source] of writers) {
    if (!lines.some((line) => line.owner === file)) {
      found.push(`${UNLISTED}: ${file}`);
      continue;
    }
    for (const [, name] of source.matchAll(DATA_FILE)) {
      if (!listed.has(name)) found.push(`${UNLISTED}: ${file} names ${name}`);
    }
  }
  for (const line of lines) {
    const source = writers.find(([file]) => file === line.owner)?.[1];
    const [first] = line.path.split('/');
    if (!source || !new RegExp(`['"\`/]${first.replaceAll('.', '\\.')}['"\`/]`).test(source)) {
      found.push(`[R-PERS-1] ${line.owner} does not write .ontology-atlas/${line.path}: remove its line from ${LIST}, or name its owner`);
    }
  }
  return found;
}

describe('the records the page writes', () => {
  const files = pageSource();
  const lines = pageLines(readFileSync(path.join(process.cwd(), LIST), 'utf8'));

  it('each have a line in app-files.toml that names their writer', () => {
    expect(files.size, 'no page file read').toBeGreaterThan(1_000);
    expect(lines.length, 'no line of the page read').toBeGreaterThan(0);
    expect(offences(files, lines)).toEqual([]);
  });

  const planted = 'src/features/library/lib/planted.ts';

  it.each([
    ['a shared record', "openSharedSidecarFile(vault, 'marks.json')"],
    ['a folder of copies', 'keepCopy(vault, `.ontology-atlas/kept/${id}`, text)'],
  ])('refuses %s with no line', (_, source) => {
    expect(offences(new Map([...files, [planted, source]]), lines)).toEqual([`${UNLISTED}: ${planted}`]);
  });

  it('refuses a second file of an owner, and a line whose owner does not write it', () => {
    const [{ owner }] = lines;
    const second = `${files.get(owner)}\nopenSharedSidecarFile(vault, 'marks.json');`;
    expect(offences(new Map([...files, [owner, second]]), lines)).toEqual([`${UNLISTED}: ${owner} names marks.json`]);
    expect(offences(files, [...lines, { path: 'gone.json', owner }])).toEqual([
      `[R-PERS-1] ${owner} does not write .ontology-atlas/gone.json: remove its line from ${LIST}, or name its owner`,
    ]);
  });
});
