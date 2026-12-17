import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VAULT_SOURCES_DIR } from '@/shared/lib/vault-folder/vault-sources-dir';
import { isPrunedDirName, vaultWalkSkipsFolder } from '@/shared/lib/vault-folder/walk-skips';

/**
 * The walk is Rust's (`confined-files`): the app, the agent's program and undo list one set of
 * notes. The WebView keeps only the folder names a walk never enters, so a folder list it offers
 * never names one the walk skips. No Rust runs in this lane, so the native rule's values are read
 * from its `pub const` items.
 */
const confinedFiles = (file: string) =>
  readFileSync(resolve(__dirname, '../../../src-tauri/crates/confined-files/src', file), 'utf8');

/** Every `pub const NAME: T = value;` of a Rust file: a number, a string, or a list of strings. */
function rustConsts(source: string): Map<string, number | string | string[]> {
  const values = new Map<string, number | string | string[]>();
  for (const [, name, raw] of source.matchAll(/^pub const (\w+): [^=]+=\s*([^;]+);/gm)) {
    const value = raw!.trim();
    if (value.startsWith('[')) values.set(name!, [...value.matchAll(/"([^"]+)"/g)].map((match) => match[1]!));
    else if (value.startsWith('"')) values.set(name!, value.slice(1, -1));
    else if (/^[\d_]+$/.test(value)) values.set(name!, Number(value.replaceAll('_', '')));
  }
  return values;
}

const native = new Map([...rustConsts(confinedFiles('vault_walk.rs')), ...rustConsts(confinedFiles('slug_rules.rs'))]);

describe('vault walk rules: the folders the WebView offers are the folders the walk enters', () => {
  it('leave the same folders unentered', () => {
    const skipped = native.get('VAULT_SKIPPED_FOLDERS');
    expect(Array.isArray(skipped) && skipped.length > 0, 'VAULT_SKIPPED_FOLDERS is a non-empty list in confined-files').toBe(true);
    const names = skipped as string[];
    expect(names.filter((name) => !isPrunedDirName(name) || !vaultWalkSkipsFolder(name))).toEqual([]);
    const kept = ['notes', 'docs', 'src', 'target', 'vendor', 'coverage', 'sources'].filter((name) => !names.includes(name));
    expect(kept.filter((name) => vaultWalkSkipsFolder(name))).toEqual([]);
    expect(vaultWalkSkipsFolder('.git')).toBe(true);
  });

  it('name the same sources folder', () => {
    expect(native.get('VAULT_SOURCES_DIR')).toBe(VAULT_SOURCES_DIR);
  });
});
