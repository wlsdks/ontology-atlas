import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUILD_OUTPUT_DIRS,
  CACHE_DIR_TAG,
  VAULT_SKIPPED_PROBE_MAX_ENTRIES,
  VAULT_SOURCES_DIR,
  VAULT_WALK_MAX_DEPTH,
  VAULT_WALK_MAX_ENTRIES,
  isPrunedDirName,
  isVaultSourcePath,
  vaultWalkSkipsFolder,
  walkedKind,
} from '@/entities/docs-vault/lib/local-manifest/walk-vault';

/**
 * The WebView walk and the native walk (the app, the agent's program and undo share one rule in
 * `confined-files`) must list the same notes; a note one lists and the other does not is the
 * falsifier of decision c523326c. No Rust runs in this lane, so the native rule's values are read
 * from its `pub const` items and the WebView side is asked through what it exports.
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
const nativeList = (name: string) => {
  const list = native.get(name);
  expect(Array.isArray(list) && list.length > 0, `${name} is not a non-empty list in confined-files`).toBe(true);
  return list as string[];
};

describe('vault walk rules: the WebView and the native walk keep one rule', () => {
  it('stop at the same depth, entry ceiling and build-output probe budget', () => {
    expect(native.get('VAULT_WALK_MAX_DEPTH')).toBe(VAULT_WALK_MAX_DEPTH);
    expect(native.get('VAULT_WALK_MAX_ENTRIES')).toBe(VAULT_WALK_MAX_ENTRIES);
    expect(native.get('VAULT_SKIPPED_PROBE_MAX_ENTRIES')).toBe(VAULT_SKIPPED_PROBE_MAX_ENTRIES);
  });

  it('leave the same folders unentered', () => {
    const skipped = nativeList('VAULT_SKIPPED_FOLDERS');
    expect(skipped.filter((name) => !isPrunedDirName(name) || !vaultWalkSkipsFolder(name))).toEqual([]);
    const kept = ['notes', 'docs', 'src', 'target', 'vendor', 'coverage', 'sources'].filter((name) => !skipped.includes(name));
    expect(kept.filter((name) => vaultWalkSkipsFolder(name))).toEqual([]);
    expect(vaultWalkSkipsFolder('.git')).toBe(true);
  });

  it('look into the same build output folders for notes', () => {
    expect([...BUILD_OUTPUT_DIRS].sort()).toEqual([...nativeList('VAULT_BUILD_OUTPUT_FOLDERS')].sort());
  });

  it('read the same cache marker and the same sources folder', () => {
    expect(native.get('VAULT_CACHE_DIR_TAG')).toBe(CACHE_DIR_TAG);
    expect(native.get('VAULT_SOURCES_DIR')).toBe(VAULT_SOURCES_DIR);
  });

  it('list the same image files', () => {
    const images = nativeList('VAULT_IMAGE_EXTENSIONS');
    expect(images.filter((ext) => walkedKind(`a.${ext}`, `a.${ext}`) !== 'image')).toEqual([]);
    expect(images.filter((ext) => walkedKind(`a.${ext.toUpperCase()}`, `a.${ext.toUpperCase()}`) !== 'image')).toEqual([]);
    const others = ['tiff', 'ico', 'heic', 'pdf', 'txt'].filter((ext) => !images.includes(ext));
    expect(others.filter((ext) => walkedKind(`a.${ext}`, `a.${ext}`) === 'image')).toEqual([]);
  });

  it('anchor the sources folder at the vault root', () => {
    const sourcePaths = Object.fromEntries(
      ['sources/a.pdf', 'sources/notes/a.md', 'notes/sources/a.md', 'notes/sources/a.pdf', 'sources.md'].map((path) => [path, isVaultSourcePath(path)]),
    );
    expect(sourcePaths).toEqual({
      'sources/a.pdf': true,
      'sources/notes/a.md': true,
      'notes/sources/a.md': false,
      'notes/sources/a.pdf': false,
      'sources.md': false,
    });
  });
});
