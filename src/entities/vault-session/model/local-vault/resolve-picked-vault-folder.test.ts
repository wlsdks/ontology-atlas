import { describe, expect, it, vi } from 'vitest';

import { isCodeProjectWithoutMap, resolvePickedVaultFolder } from './resolve-picked-vault-folder';

describe('finding the map inside a picked folder: a person picks a project and expects to see the map', () => {
  const vaultInside = (names: Record<string, string[]>) =>
    vi.fn(async (path: string) => names[path] ?? null);

  it('opens the map inside when a project was picked and holds one', async () => {
    const read = vaultInside({ atlas: ['orders.md', 'billing.md'] });
    const result = await resolvePickedVaultFolder('/Users/dana/my-product', read);

    expect(result.rootPath).toBe('/Users/dana/my-product/atlas');
    // ⚠️ Never silent. Opening a different folder from the one a person chose is only acceptable
    // while the screen says so.
    expect(result.redirected, 'silently opening another folder would not do what the product was told').toBe(true);
  });

  it('opens the picked folder as is when there is no map', async () => {
    const read = vaultInside({});
    const result = await resolvePickedVaultFolder('/Users/dana/plain-vault', read);
    expect(result.rootPath).toBe('/Users/dana/plain-vault');
    expect(result.redirected).toBe(false);
  });

  /*
   * The narrow half of the rule. A project with its own `atlas/` source module would otherwise open
   * an empty vault — the person sees nothing and has no idea why, which is worse than the failure
   * this whole function exists to fix.
   */
  it('does not redirect for a folder that merely shares the name; a map needs Markdown', async () => {
    const read = vaultInside({ atlas: ['index.ts', 'render.ts'] });
    const result = await resolvePickedVaultFolder('/Users/dana/my-product', read);
    expect(result.rootPath, 'opening a source folder as a vault would show an empty map').toBe(
      '/Users/dana/my-product',
    );
    expect(result.redirected).toBe(false);
  });

  it('opens a map kept in docs/ontology, but not pages that only write about one', async () => {
    const repository = '/Users/dana/my-product';
    const map = vaultInside({ 'docs/ontology': ['project.md', 'domains', 'capabilities'] });
    expect(await resolvePickedVaultFolder(repository, map)).toEqual({ rootPath: `${repository}/docs/ontology`, redirected: true });
    const pages = vaultInside({ 'docs/ontology': ['what-is-an-ontology.md', 'images'] });
    expect(await resolvePickedVaultFolder(repository, pages)).toEqual({ rootPath: repository, redirected: false });
  });

  it('does not treat an empty atlas folder as a map either', async () => {
    const read = vaultInside({ atlas: [] });
    const result = await resolvePickedVaultFolder('/Users/dana/my-product', read);
    expect(result.redirected).toBe(false);
  });

  it('leaves it alone when the map itself was picked directly', async () => {
    // The picked folder is the vault; there is no `atlas` inside it, so nothing moves.
    const read = vaultInside({});
    const result = await resolvePickedVaultFolder('/Users/dana/my-product/atlas', read);
    expect(result.rootPath).toBe('/Users/dana/my-product/atlas');
    expect(result.redirected).toBe(false);
  });

  it('stays in a project\'s own map although it holds a folder of the same name', async () => {
    const read = vaultInside({ '': ['project.md', 'atlas'], atlas: ['naming.md'] });
    const result = await resolvePickedVaultFolder('/Users/dana/my-product/atlas', read);
    expect(result).toEqual({ rootPath: '/Users/dana/my-product/atlas', redirected: false });
  });

  it('finds the map inside a code project that is itself called atlas', async () => {
    const read = vaultInside({ '': ['README.md', 'package.json', 'docs'], 'docs/ontology': ['project.md', 'domains'] });
    const result = await resolvePickedVaultFolder('/Users/dana/atlas', read);
    expect(result).toEqual({ rootPath: '/Users/dana/atlas/docs/ontology', redirected: true });
  });

  it('treats an unreadable folder as "open as is", not an error', async () => {
    const read = vi.fn(async () => {
      throw new Error('permission denied');
    });
    const result = await resolvePickedVaultFolder('/Users/dana/my-product', read);
    expect(result.rootPath).toBe('/Users/dana/my-product');
    expect(result.redirected).toBe(false);
  });

  it('does not let a trailing separator corrupt the path', async () => {
    const read = vaultInside({ atlas: ['a.md'] });
    const result = await resolvePickedVaultFolder('/Users/dana/my-product/', read);
    expect(result.rootPath).toBe('/Users/dana/my-product/atlas');
  });
});

describe('a picked code project with no map yet gets its map beside the code, never in its root', () => {
  it.each([
    ['a package manifest', ['package.json', 'src', 'README.md']],
    ['a Rust manifest', ['Cargo.toml', 'src']],
    ['a Gradle build', ['build.gradle.kts', 'app']],
    ['a Python project', ['pyproject.toml', 'pkg']],
  ])('treats a folder with %s and no concepts as a code project', (_label, names) => {
    expect(isCodeProjectWithoutMap(names)).toBe(true);
  });

  it.each([
    ['a project concept', ['package.json', 'project.md']],
    ['a domains folder', ['package.json', 'domains']],
    ['the app records folder', ['package.json', '.ontology-atlas']],
    ['a projects folder', ['package.json', 'projects']],
    ['a documents wiki', ['requirements.txt', 'wiki', 'sources']],
  ])('opens the folder itself when it already holds %s', (_label, names) => {
    expect(isCodeProjectWithoutMap(names)).toBe(false);
  });

  it('opens a folder of plain Markdown, or a bare Git repository, as it is', () => {
    expect(isCodeProjectWithoutMap(['notes.md', 'wiki'])).toBe(false);
    expect(isCodeProjectWithoutMap(['.git', 'README.md'])).toBe(false);
  });
});
