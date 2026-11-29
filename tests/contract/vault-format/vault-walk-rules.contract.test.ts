import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUILD_OUTPUT_DIRS,
  VAULT_SKIPPED_PROBE_MAX_ENTRIES,
  VAULT_SOURCES_DIR,
  VAULT_WALK_MAX_DEPTH,
  VAULT_WALK_MAX_ENTRIES,
  isVaultSourcePath,
} from '@/entities/docs-vault/lib/local-manifest/walk-vault';

const repoRoot = resolve(__dirname, '../../..');
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8');
/** The one rule every native walk uses: the app's, the agent's program's, undo's and the index's. */
const ruleSource = read('src-tauri/crates/confined-files/src/vault_walk.rs');
const appWalk = read('src-tauri/src/vault/walk.rs');
const appIndex = read('src-tauri/src/vault/index.rs');
const agentWalk = read('src-tauri/crates/confined-files/src/markdown_walk.rs');
const undoScan = read('src-tauri/crates/agent-undo/src/vault_scan.rs');
const serverSlugRules = readFileSync(resolve(repoRoot, 'src-tauri/crates/confined-files/src/slug_rules.rs'), 'utf8');
const tsSource = ['walk-vault.ts', 'build-local-manifest.ts']
  .map((file) => readFileSync(resolve(repoRoot, 'src/entities/docs-vault/lib/local-manifest', file), 'utf8'))
  .join('\n');

/** The quoted names of a Rust `[&str; N]` or a TS `new Set([...])` list. */
const quotedNames = (list: string | undefined) =>
  [...(list ?? '').matchAll(/["']([^"']+)["']/g)].map((match) => match[1]!).sort();

/**
 * The WebView walk, the app's walk and the agent's program must list the same notes: a note one
 * lists and another does not is the falsifier of decision c523326c. The native walks share one
 * rule in `confined-files`, so this compares the WebView's constants with it and checks that no
 * native walk keeps a list of its own. The walk logic itself is tested in each crate
 * (`the_app_the_agent_and_undo_see_the_same_notes`) and in `walk-vault.test.ts`.
 */
describe('vault walk rules: the WebView, the app and the agent keep one rule', () => {
  it('the depth cap is the same', () => {
    expect(VAULT_WALK_MAX_DEPTH).toBe(12);
    expect(ruleSource).toMatch(/pub const VAULT_WALK_MAX_DEPTH: usize = 12;/);
  });

  it('keeps the web and native entry ceilings aligned', () => {
    expect(VAULT_WALK_MAX_ENTRIES).toBe(100000);
    const nativeLimit = /pub const VAULT_WALK_MAX_ENTRIES: usize = ([\d_]+);/.exec(ruleSource)?.[1];
    expect(nativeLimit?.replaceAll('_', '')).toBe(String(VAULT_WALK_MAX_ENTRIES));
  });

  it('the pruned directory list is the same', () => {
    const web = quotedNames(/PRUNE_BY_NAME = new Set\(\[([^\]]*)\]\)/.exec(tsSource)?.[1]);
    const native = quotedNames(/pub const VAULT_SKIPPED_FOLDERS: \[&str; \d+\] = \[([^\]]*)\]/.exec(ruleSource)?.[1]);
    expect(native).toEqual(['build', 'dist', 'node_modules', 'out']);
    expect(web).toEqual(native);
  });

  it('both look into the same build output folders, with the same budget, to say which hold notes', () => {
    const native = quotedNames(/pub const VAULT_BUILD_OUTPUT_FOLDERS: \[&str; \d+\] = \[([^\]]*)\]/.exec(ruleSource)?.[1]);
    expect(native).toEqual(['build', 'dist', 'out']);
    expect([...BUILD_OUTPUT_DIRS].sort()).toEqual(native);
    const budget = /pub const VAULT_SKIPPED_PROBE_MAX_ENTRIES: usize = ([\d_]+);/.exec(ruleSource)?.[1];
    expect(budget?.replaceAll('_', '')).toBe(String(VAULT_SKIPPED_PROBE_MAX_ENTRIES));
  });

  it('no native walk keeps a skip list or limit of its own', () => {
    // Test fixtures plant those folders; only the code above a file's test module is judged.
    const production = (source: string) => source.split('#[cfg(test)]\nmod tests')[0]!;
    for (const [name, whole] of Object.entries({ appWalk, appIndex, agentWalk, undoScan })) {
      const source = production(whole);
      expect(source, name).not.toMatch(/SKIPPED_FOLDERS|PRUNE_DIR_NAMES|MAX_DEPTH: usize|MAX_FILES: usize/);
      expect(source, name).not.toMatch(/"node_modules"/);
    }
    expect(agentWalk).toMatch(/walk_vault/);
    expect(undoScan).toMatch(/walk_vault_files/);
    expect(undoScan).toMatch(/vault_walk_lists/);
    expect(appWalk).toMatch(/confined_files::walk_vault_files/);
    expect(appIndex).toMatch(/confined_files::walk_vault_files/);
  });

  it('the cache marker file name is the same', () => {
    expect(tsSource).toMatch(/CACHE_DIR_TAG = 'CACHEDIR\.TAG'/);
    expect(ruleSource).toMatch(/pub const VAULT_CACHE_DIR_TAG: &str = "CACHEDIR\.TAG";/);
  });

  /**
   * Image extensions are a regex in TS and a list in Rust, so the strings cannot be
   * compared. Each side's **set** is extracted and compared instead.
   */
  it('the image extension set is the same', () => {
    const tsMatch = /IMAGE_EXT = \/\\\.\(([^)]+)\)\$\/i/.exec(tsSource);
    expect(tsMatch, 'could not read IMAGE_EXT on the TS side; did the regex shape change').toBeTruthy();
    // `png|jpe?g|gif|…` → the extension set. `jpe?g` covers both jpg and jpeg.
    const tsExts = new Set(
      tsMatch![1]!.split('|').flatMap((token) => (token === 'jpe?g' ? ['jpg', 'jpeg'] : [token])),
    );

    const rustMatch = /VAULT_IMAGE_EXTENSIONS: \[&str; \d+\] =\s*\[([^\]]+)\]/.exec(ruleSource);
    expect(rustMatch, 'could not read VAULT_IMAGE_EXTENSIONS on the Rust side').toBeTruthy();
    const rustExts = new Set(
      rustMatch![1]!.split(',').map((s) => s.trim().replace(/"/g, '')).filter(Boolean),
    );

    expect([...rustExts].sort()).toEqual([...tsExts].sort());
  });

  /**
   * The library folder is the one place the two walks keep a file the parser will never
   * open. If only one side kept it, dropping a PDF into `sources/` would change the
   * fingerprint on one surface and not the other — the list would refresh in the app and
   * sit still on the web, or the reverse.
   */
  it('the sources folder is named identically on both sides', () => {
    expect(VAULT_SOURCES_DIR).toBe('sources');
    expect(tsSource).toMatch(/export const VAULT_SOURCES_DIR = 'sources';/);
    expect(serverSlugRules).toMatch(/pub const VAULT_SOURCES_DIR: &str = "sources";/);
  });

  it('the MCP server names the sources folder like the app, and the app anchors it at the root', () => {
    expect(serverSlugRules).toMatch(/pub const VAULT_SOURCES_DIR: &str = "sources";/);
    const sourcePaths = Object.fromEntries(
      ['sources/a.pdf', 'sources/notes/a.md', 'notes/sources/a.md', 'sources.md'].map((path) => [path, isVaultSourcePath(path)]),
    );
    expect(sourcePaths).toEqual({
      'sources/a.pdf': true,
      'sources/notes/a.md': true,
      'notes/sources/a.md': false,
      'sources.md': false,
    });
  });

  it('both walks anchor the sources prefix at the vault root', () => {
    // `notes/sources/a.pdf` must stay an ignored file on both sides.
    expect(isVaultSourcePath('sources/a.pdf')).toBe(true);
    expect(isVaultSourcePath('notes/sources/a.pdf')).toBe(false);
    expect(serverSlugRules).toMatch(/pub fn is_vault_source_path[\s\S]*?starts_with\("sources\/"\)/);
    expect(ruleSource).toMatch(/is_vault_source_path\(relative\)/);
  });

  it('both skip hidden files (starting with .)', () => {
    expect(tsSource).toMatch(/name\.startsWith\('\.'\)/);
    expect(ruleSource).toMatch(/name\.starts_with\('\.'\)/);
  });

  it('the Rust fingerprint carries no body, which is the reason this command exists', () => {
    const stamp = /struct VaultStamp \{[\s\S]*?\n\}/.exec(appWalk)?.[0] ?? '';
    expect(stamp).toBeTruthy();
    expect(stamp).toMatch(/relative_path/);
    expect(stamp).toMatch(/last_modified/);
    expect(stamp, 'if the fingerprint carries the body, the IPC saving is gone').not.toMatch(/\btext\b|\bbytes\b/);
  });

  /**
   * The size rides along with the mtime for one reason: a raw source is listed by size
   * and never opened. Without it the app would call `getFile()` on every PDF, and under
   * Tauri that is `read_vault_binary_file` — the whole document across IPC for one
   * number, exactly the waste this command exists to remove.
   */
  it('the fingerprint carries a size, and it is still metadata', () => {
    const stamp = /struct VaultStamp \{[\s\S]*?\n\}/.exec(appWalk)?.[0] ?? '';
    expect(stamp).toMatch(/size: u64/);
    expect(tsSource).toMatch(/bytes: stamp\.size/);
  });
});
