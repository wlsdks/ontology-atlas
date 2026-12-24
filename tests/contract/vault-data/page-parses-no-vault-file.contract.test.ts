import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

import { describe, expect, it } from 'vitest';

import { blankComments } from '../../../scripts/quality/source-language/inventory.mjs';
import { repositoryFiles } from '../../helpers/repository-files';

/**
 * The files Atlas keeps in a vault's `.ontology-atlas/` have one parser each, in Rust
 * (`docs/architecture/detail/persistence.md`): a second one on the page drops a newer build's lines
 * or calls its file damaged. What still parses one here is named with the slice that ends it.
 */
const WAITS_FOR_ITS_SLICE: Record<string, { files: string[]; slice: 'S19' | 'S30' }> = {
  'src/entities/library-round/model/round-record.ts': { files: ['rounds.json', 'map-check-schedule.json'], slice: 'S19' },
  'src/shared/lib/connectors/connector-record.ts': { files: ['connectors.json'], slice: 'S30' },
};
/** The agents' own configuration, no file of Atlas's. */
const AGENT_CONFIGURATION = ['src/entities/vault-session/lib/mcp-json-entry.ts', 'src/entities/vault-session/model/local-vault/vault-sidecars.ts'];

const READS_A_VAULT_FILE = /\b(?:openVaultSidecar|openSharedSidecarFile|readTextFileIfPresent)\(|getDirectoryHandle\(['"]\.ontology-atlas['"]/;
const PARSES = /\bJSON\.parse\(/;

const text = (file: string) => readFileSync(file, 'utf8');
/** Whether code says it. Neither pattern has room for a comment, so a text without a match is not parsed. */
const says = (file: string, pattern: RegExp, textOf: (file: string) => string) => pattern.test(textOf(file)) && pattern.test(blankComments(file, textOf(file)));
const sources = repositoryFiles('src').filter((file) => /\.(?:tsx?|mts)$/.test(file) && !/\.(?:test|spec|fixture)\.tsx?$/.test(file));

/** The modules `file` imports by name; a type leaves no parser behind. */
function importsOf(file: string, text: string): string[] {
  return [...text.matchAll(/^import\s+(?!type\b)[^;]*?from\s+['"]((?:@\/|\.)[^'"]+)['"]/gms)].flatMap(([, from]) => {
    const base = normalize(from!.startsWith('@/') ? join('src', from!.slice(2)) : join(dirname(file), from!));
    return [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`].filter((path) => /\.\w+$/.test(path) && existsSync(path));
  });
}

/** The modules that turn a vault file's text into values: the one that reads it, or one it imports. */
function parsersOf(files: readonly string[], textOf: (file: string) => string): string[] {
  const readers = files.filter((file) => says(file, READS_A_VAULT_FILE, textOf));
  const near = new Set(readers.flatMap((file) => [file, ...importsOf(file, blankComments(file, textOf(file)))]));
  return [...near].filter((file) => says(file, PARSES, textOf)).sort();
}

describe('the page parses no vault file', () => {
  it('but those whose slice is still to come', () => {
    const named = [...Object.keys(WAITS_FOR_ITS_SLICE), ...AGENT_CONFIGURATION].sort();
    expect(parsersOf(sources, text), 'read it in `src-tauri/crates/vault-records` and ask for it with `call`').toEqual(named);
  });

  it('and each of those is a line of the files Atlas writes', () => {
    const written = readFileSync('src-tauri/app-files.toml', 'utf8');
    const paths = Object.values(WAITS_FOR_ITS_SLICE).flatMap(({ files }) => files);
    for (const path of paths) expect(written).toContain(`path = "${path}"`);
  });

  it('and a comment that names either is no parser', () => {
    const held: Record<string, string> = { 'src/a.ts': "// openSharedSidecarFile(vault, 'x.json')\nJSON.parse(text);", 'src/b.ts': "openSharedSidecarFile(vault, 'x.json'); // JSON.parse(text)" };
    expect(parsersOf(Object.keys(held), (file) => held[file]!)).toEqual([]);
  });

  it.each([
    ['in the module that reads it', { 'src/a.ts': "const file = openSharedSidecarFile(vault, 'x.json');\nJSON.parse(text);" }, ['src/a.ts']],
    ['in the module it hands the text to', { 'src/entities/library-round/model/round-store.ts': text('src/entities/library-round/model/round-store.ts') }, ['src/entities/library-round/model/round-record.ts']],
  ])('counts a parser %s', (_name, files, found) => {
    const held: Record<string, string> = files;
    expect(parsersOf(Object.keys(held), (file) => held[file] ?? text(file))).toEqual(found);
  });
});
