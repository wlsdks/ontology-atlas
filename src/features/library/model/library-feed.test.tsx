import { openLibraryFolder, sha256Of, type LibraryFolder } from '@/tests/helpers/library-through-rust';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LibraryFeed, SOURCE_HASH_CHUNK, SOURCE_HASH_TELL_MS, type LibraryLook } from './library-feed';

const pathOf = (at: number) => `sources/s${at}.md`;
const textOf = (at: number) => `Source ${at}.\n`;

/** `count` sources, every one cited with its hash by one page a finished run wrote, so each has to be measured. */
function citedSources(count: number): Record<string, string> {
  const all = Array.from({ length: count }, (_, at) => at);
  return {
    ...Object.fromEntries(all.map((at) => [pathOf(at), textOf(at)])),
    'wiki/all.md': ['---', 'title: All', 'sources:', ...all.map((at) => `  - ${pathOf(at)}`), 'source_hash:', ...all.map((at) => `  ${pathOf(at)}: ${sha256Of(textOf(at))}`), '---', ''].join('\n'),
    'wiki/_log.md': `# Wiki log\n\n## [2026-11-19T01:00:00Z] compile | ${all.map(pathOf).join(', ')} → all (new) | agent:claude\n`,
  };
}

const lookAt = (folder: LibraryFolder, day = 'one'): LibraryLook => ({
  at: folder.held().identity!, files: folder.manifest().sources ?? [], language: 'en', day, rootPath: folder.root,
});

const hashCalls = (folder: LibraryFolder) => folder.calls.filter((call) => call.command === 'hash_vault_files').map((call) => call.args.relativePaths as string[]);
const checking = (feed: LibraryFeed) => feed.answered()?.progress.byState.checking;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('hashing the sources Rust names', () => {
  it('asks for one chunk at a time and tells Rust what it found once it is an interval old', async () => {
    const folder = await openLibraryFolder(citedSources(600));
    const letThrough = folder.hold('hash_vault_files');
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += SOURCE_HASH_TELL_MS));
    const feed = new LibraryFeed();
    feed.look(lookAt(folder));
    await waitFor(() => expect(hashCalls(folder)).toHaveLength(1));
    expect(hashCalls(folder)[0]).toHaveLength(SOURCE_HASH_CHUNK);
    expect(checking(feed)).toBe(600);
    await letThrough();
    await waitFor(() => expect(checking(feed)).toBe(600 - SOURCE_HASH_CHUNK));
    await letThrough();
    await letThrough();
    await waitFor(() => expect(feed.answered()?.progress.compiled).toBe(600));
    expect(new Set(hashCalls(folder).flat()).size).toBe(600);
    expect(hashCalls(folder).flat()).toHaveLength(600);
  });

  it('holds back chunks that finish within one interval, so the screens are not redrawn per chunk', async () => {
    const folder = await openLibraryFolder(citedSources(600));
    vi.spyOn(performance, 'now').mockReturnValue(0);
    const feed = new LibraryFeed();
    const told: Array<number | undefined> = [];
    feed.subscribe(() => told.push(checking(feed)));
    feed.look(lookAt(folder));
    await waitFor(() => expect(checking(feed)).toBe(0));
    expect(new Set(told.filter((count) => count !== undefined))).toEqual(new Set([600, 0]));
  });

  it('stops after the chunk that is out once the screen left, and goes on when it looks again', async () => {
    const folder = await openLibraryFolder(citedSources(600));
    const letThrough = folder.hold('hash_vault_files');
    const feed = new LibraryFeed();
    feed.look(lookAt(folder));
    await waitFor(() => expect(hashCalls(folder)).toHaveLength(1));
    feed.rest();
    await letThrough();
    await Promise.resolve();
    expect(hashCalls(folder)).toHaveLength(1);
    feed.look(lookAt(folder));
    await letThrough();
    await letThrough();
    await waitFor(() => expect(checking(feed)).toBe(0));
    expect(hashCalls(folder).flat()).toHaveLength(600);
  });
});

describe('asking for the rows', () => {
  it('asks nothing again about the same look', async () => {
    const folder = await openLibraryFolder(citedSources(2));
    const feed = new LibraryFeed();
    feed.look(lookAt(folder));
    await waitFor(() => expect(checking(feed)).toBe(0));
    const asked = folder.calls.length;
    feed.look(lookAt(folder));
    await Promise.resolve();
    expect(folder.calls).toHaveLength(asked);
  });

  it('starts again with every hash it holds when Rust forgot its last answer', async () => {
    const folder = await openLibraryFolder(citedSources(3));
    const feed = new LibraryFeed();
    feed.look(lookAt(folder));
    await waitFor(() => expect(checking(feed)).toBe(0));
    // Another reader of the same folder starts from nothing, which forgets the answer the feed holds.
    await folder.ask({ asks: 'rows', base: null, measured: [] });
    const hashed = hashCalls(folder).length;
    const { version } = feed.answered()!;
    feed.look(lookAt(folder, 'two'));
    await waitFor(() => expect(feed.answered()!.version).toBeGreaterThan(version));
    expect(feed.answered()!.progress.compiled).toBe(3);
    expect(hashCalls(folder)).toHaveLength(hashed);
  });

  it('keeps the last answer when the folder moved under the question, and answers the next look', async () => {
    const folder = await openLibraryFolder(citedSources(1));
    const feed = new LibraryFeed();
    feed.look(lookAt(folder));
    await waitFor(() => expect(checking(feed)).toBe(0));
    const before = feed.answered();
    const old = lookAt(folder, 'two');
    await folder.save({ 'sources/new.md': 'New.\n' });
    feed.look(old);
    await waitFor(() => expect(folder.calls.filter((call) => call.command === 'open_vault_library').length).toBeGreaterThan(2));
    expect(feed.answered()).toBe(before);
    feed.look(lookAt(folder));
    await waitFor(() => expect(feed.answered()!.sources.map((row) => [row.path, row.state])).toEqual([['sources/new.md', 'not-compiled'], [pathOf(0), 'compiled']]));
  });
});
