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
/** S29 taught these to keep a newer file; no slice moves them yet. */
const KEPT_BY_THE_PAGE: Record<string, string> = {
  'src/entities/analysis-record/model/analysis-record.mts': 'analyses/',
  'src/entities/library-collection/model/library-collection.ts': 'library-collections.json',
  'src/shared/lib/meaning-transition/acp-work-receipt.ts': 'acp-work.jsonl',
};
/** The agents' own configuration, no file of Atlas's. */
const AGENT_CONFIGURATION = ['src/entities/vault-session/lib/mcp-json-entry.ts', 'src/entities/vault-session/model/local-vault/vault-sidecars.ts'];

const READS_A_VAULT_FILE = /\b(?:openVaultSidecar|openSharedSidecarFile|readTextFileIfPresent|readTauriLibraryCollections)\(|getDirectoryHandle\(['"]\.ontology-atlas['"]/;
const PARSES = /\bJSON\.parse\(/;

const code = (file: string) => blankComments(file, readFileSync(file, 'utf8'));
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
  const readers = files.filter((file) => READS_A_VAULT_FILE.test(textOf(file)));
  const near = new Set(readers.flatMap((file) => [file, ...importsOf(file, textOf(file))]));
  return [...near].filter((file) => PARSES.test(textOf(file))).sort();
}

describe('the page parses no vault file', () => {
  it('but those whose slice is still to come', () => {
    const named = [...Object.keys(WAITS_FOR_ITS_SLICE), ...Object.keys(KEPT_BY_THE_PAGE), ...AGENT_CONFIGURATION].sort();
    expect(parsersOf(sources, code), 'read it in `src-tauri/crates/vault-records` and ask for it with `call`').toEqual(named);
  });

  it('and each of those is a line of the files Atlas writes', () => {
    const written = readFileSync('src-tauri/app-files.toml', 'utf8');
    const paths = [...Object.values(WAITS_FOR_ITS_SLICE).flatMap(({ files }) => files), 'library-collections.json', 'acp-work.jsonl'];
    for (const path of paths) expect(written).toContain(`path = "${path}"`);
  });

  it.each([
    ['in the module that reads it', { 'src/a.ts': "const file = openSharedSidecarFile(vault, 'x.json');\nJSON.parse(text);" }, ['src/a.ts']],
    ['in the module it hands the text to', { 'src/entities/library-round/model/round-store.ts': code('src/entities/library-round/model/round-store.ts') }, ['src/entities/library-round/model/round-record.ts']],
  ])('counts a parser %s', (_name, files, found) => {
    const held: Record<string, string> = files;
    expect(parsersOf(Object.keys(held), (file) => held[file] ?? code(file))).toEqual(found);
  });
});
