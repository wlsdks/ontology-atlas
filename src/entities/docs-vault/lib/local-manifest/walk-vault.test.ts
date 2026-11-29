import { describe, expect, it } from 'vitest';

import {
  VAULT_SKIPPED_PROBE_MAX_ENTRIES,
  VAULT_WALK_MAX_DEPTH,
  VAULT_WALK_MAX_ENTRIES,
  walkVault,
} from './walk-vault';

/**
 * The walk's boundary: a repository root picked as a vault must not drag build trees across IPC.
 * Locked by what is entered, not by milliseconds, which vary by machine.
 */

type Entry = readonly [string, FakeFile | FakeDir];

class FakeFile {
  readonly kind = 'file' as const;
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
}

class FakeDir {
  readonly kind = 'directory' as const;
  /** Whether the walk entered this directory. */
  visited = false;
  readonly name: string;
  private readonly children: Entry[];
  constructor(name: string, children: Entry[]) {
    this.name = name;
    this.children = children;
  }
  async *entries(): AsyncGenerator<Entry> {
    this.visited = true;
    for (const child of this.children) yield child;
  }
  async getFileHandle(name: string): Promise<FakeFile> {
    const hit = this.children.find(([childName]) => childName === name);
    if (!hit || hit[1].kind !== 'file') throw new Error('NotFoundError');
    return hit[1];
  }
}

function dir(name: string, children: Array<FakeFile | FakeDir>): FakeDir {
  return new FakeDir(
    name,
    children.map((child) => [child.name, child] as Entry),
  );
}
const file = (name: string) => new FakeFile(name);

const run = (root: FakeDir) => walkVault(root as unknown as FileSystemDirectoryHandle);

describe('walkVault boundaries', () => {
  it('collects markdown and images from an ordinary vault', async () => {
    const result = await run(
      dir('vault', [file('a.md'), file('cover.png'), file('notes.txt'), dir('sub', [file('b.md')])]),
    );
    expect(result.entries.map((e) => e.relativePath).sort()).toEqual([
      'a.md',
      'cover.png',
      'sub/b.md',
    ]);
    expect(result.truncated).toBe(false);
    expect(result.prunedDirs).toEqual([]);
  });

  it('keeps a Markdown file under sources/ as a raw source, not a page', async () => {
    // Markdown exports and imports under `sources/` belong to the Library verbatim, not the graph.
    const result = await run(
      dir('vault', [
        file('a.md'),
        dir('sources', [file('notes.md'), file('plan.pdf'), dir('deep', [file('memo.md')])]),
        dir('wiki', [file('page.md')]),
      ]),
    );
    const kinds = Object.fromEntries(result.entries.map((e) => [e.relativePath, e.kind]));
    expect(kinds).toEqual({
      'a.md': 'md',
      'sources/notes.md': 'source',
      'sources/plan.pdf': 'source',
      'sources/deep/memo.md': 'source',
      'wiki/page.md': 'md',
    });
  });

  it('normalizes NFD filesystem names to NFC so Hangul slugs match NFC refs', async () => {
    // macOS returns NFD names while refs are NFC; an unnormalized slug would dangle.
    const nfdName = '결제.md'.normalize('NFD');
    const nfdDir = '도메인'.normalize('NFD');
    const result = await run(dir('vault', [file(nfdName), dir(nfdDir, [file(nfdName)])]));
    expect(result.entries.map((e) => e.relativePath).sort()).toEqual([
      '결제.md'.normalize('NFC'),
      `${'도메인'.normalize('NFC')}/${'결제.md'.normalize('NFC')}`,
    ]);
  });

  /** `CACHEDIR.TAG` is the public cache-directory convention (Cargo writes one into `target/`). */
  it('never descends into a directory that declares itself a cache', async () => {
    const target = dir('target', [file('CACHEDIR.TAG'), file('vendored.md')]);
    const result = await run(dir('repo', [file('README.md'), target]));

    // The tag is in the listing, so the directory is listed once and nothing in it is collected.
    expect(result.entries.map((e) => e.relativePath)).toEqual(['README.md']);
    expect(result.prunedDirs).toEqual(['target']);
  });

  it('never descends into node_modules', async () => {
    const deps = dir('node_modules', [file('readme.md')]);
    const result = await run(dir('repo', [file('a.md'), deps]));

    expect(deps.visited).toBe(false);
    expect(result.prunedDirs).toEqual(['node_modules']);
  });

  it('stops at the entry cap and says it stopped', async () => {
    const many = Array.from({ length: VAULT_WALK_MAX_ENTRIES + 50 }, (_, i) => file(`n${i}.md`));
    const result = await run(dir('vault', many));

    expect(result.entries.length).toBeLessThanOrEqual(VAULT_WALK_MAX_ENTRIES);
    // Truncation must be reported, never silent.
    expect(result.truncated).toBe(true);
  });

  it('lists sibling folders at the same time and keeps the depth-first order', async () => {
    let listing = 0;
    let peak = 0;
    class SlowDir extends FakeDir {
      override async *entries(): AsyncGenerator<Entry> {
        listing += 1;
        peak = Math.max(peak, listing);
        for (let i = 0; i < 5; i += 1) await Promise.resolve();
        listing -= 1;
        yield* super.entries();
      }
    }
    const slow = (name: string, children: Array<FakeFile | FakeDir>) =>
      new SlowDir(name, children.map((child) => [child.name, child] as Entry));
    const result = await run(
      slow('vault', [
        file('atlas.md'),
        slow('domains', [file('order.md'), slow('nested', [file('deep.md')])]),
        slow('capabilities', [file('checkout.md')]),
        slow('elements', [file('cart.md'), file('cover.png')]),
      ]),
    );

    expect(peak).toBeGreaterThan(1);
    expect(result.entries.map((e) => e.relativePath)).toEqual([
      'atlas.md',
      'domains/order.md',
      'domains/nested/deep.md',
      'capabilities/checkout.md',
      'elements/cart.md',
      'elements/cover.png',
    ]);
  });

  it('keeps the entries a depth-first walk keeps when the entry cap cuts a deep tree', async () => {
    const deep = dir('a', [dir('a1', [dir('a2', Array.from({ length: 10 }, (_, i) => file(`f${i}.md`)))])]);
    const wide = dir('b', Array.from({ length: VAULT_WALK_MAX_ENTRIES }, (_, i) => file(`n${i}.md`)));
    const result = await run(dir('vault', [deep, wide]));

    expect(result.truncated).toBe(true);
    expect(result.entries).toHaveLength(VAULT_WALK_MAX_ENTRIES);
    expect(result.entries.slice(0, 11).map((e) => e.relativePath)).toEqual([
      ...Array.from({ length: 10 }, (_, i) => `a/a1/a2/f${i}.md`),
      'b/n0.md',
    ]);
    expect(result.entries.at(-1)?.relativePath).toBe(`b/n${VAULT_WALK_MAX_ENTRIES - 11}.md`);
  });

  it('leaves build output out, as the app, the agent and undo do', async () => {
    const built = dir('build', [file('notes.md')]);
    const result = await run(
      dir('vault', [file('a.md'), built, dir('dist', [file('b.md')]), dir('out', [file('c.md')])]),
    );
    expect(result.entries.map((e) => e.relativePath)).toEqual(['a.md']);
    expect(result.prunedDirs.sort()).toEqual(['build', 'dist', 'out']);
    // Looked into only to say the notes there are not shown.
    expect(result.skippedNoteDirs).toEqual(['build', 'dist', 'out']);
    expect(built.visited).toBe(true);
  });

  it('names a build output folder that holds a note, and only such a folder', async () => {
    const result = await run(
      dir('vault', [
        dir('build', [dir('site', [file('guide.md')])]),
        dir('dist', [file('app.js'), dir('.cache', [file('hidden.md')])]),
        dir('node_modules', [dir('pkg', [file('README.md')])]),
        dir('notes', [dir('out', [file('kept.md')])]),
      ]),
    );
    expect(result.skippedNoteDirs).toEqual(['build', 'notes/out']);
    expect(result.entries).toEqual([]);
  });

  it('names a build output folder too large to look through', async () => {
    const chunks = Array.from({ length: VAULT_SKIPPED_PROBE_MAX_ENTRIES + 1 }, (_, i) => file(`chunk-${i}.js`));
    const result = await run(dir('vault', [dir('dist', chunks)]));
    expect(result.skippedNoteDirs).toEqual(['dist']);
  });

  it('skips only the folder past the depth cap and walks the rest', async () => {
    let deepest = dir('leaf', [file('deep.md')]);
    for (let i = VAULT_WALK_MAX_DEPTH; i > 0; i -= 1) {
      deepest = dir(`d${i}`, [deepest]);
    }
    const result = await run(dir('vault', [deepest, file('z.md')]));
    expect(result.truncated).toBe(true);
    expect(result.entries.map((e) => e.relativePath)).toEqual(['z.md']);
  });

  it('stops at the depth cap and says it stopped', async () => {
    let deepest = dir('leaf', [file('deep.md')]);
    for (let i = 0; i < VAULT_WALK_MAX_DEPTH + 2; i += 1) {
      deepest = dir(`d${i}`, [deepest]);
    }
    const result = await run(deepest);

    expect(result.truncated).toBe(true);
  });
});
