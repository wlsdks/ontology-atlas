import { openLibraryFolder, sha256Of } from '@/tests/helpers/library-through-rust';
import { describe, expect, it, vi } from 'vitest';

import { askRoundLibrary } from './ask-round-library';

const PLAN = 'sources/planning/plan.md';
const TERMS = 'sources/legal/terms.md';
const WRITTEN = { [PLAN]: 'The plan.\n', [TERMS]: 'The terms.\n' };
const NOW = { [PLAN]: 'Another plan.\n', [TERMS]: 'Other terms.\n' };

const page = (title: string, source: keyof typeof WRITTEN) => `---
title: ${title}
created_by: agent:claude
compiled_at: 2025-06-17T00:00:00Z
sources: [${source}]
source_hash:
  ${source}: ${sha256Of(WRITTEN[source]!)}
status: draft
summary: ${title}.
---
## Summary
${title}. See [[wiki/${title === 'plan' ? 'terms' : 'plan'}]].
## Facts
- One fact. [[src:${source}#l1]]
## Decisions
## Open questions
## Not in sources
`;

const PAGES = { 'wiki/plan.md': page('plan', PLAN), 'wiki/terms.md': page('terms', TERMS), 'wiki/_log.md': '# Wiki log\n' };
const hashesOf = (files: Record<string, string>) => new Map(Object.entries(files).map(([path, text]) => [path, sha256Of(text)]));
const everything = { paths: [], ownDocumentsOnly: false, fromService: [] };

const noRevision = async () => false;

describe('what a round asks of the open folder', () => {
  it('finds nothing to write again while every source is the one its page recorded, and sends no pages', async () => {
    const folder = await openLibraryFolder({ ...WRITTEN, ...PAGES, 'sources/orphan.md': 'Nobody wrote this up.\n' });
    const library = await askRoundLibrary(folder.manifest, noRevision, 'en', { scope: everything, hashes: hashesOf(WRITTEN) });
    expect(library).toEqual({ check: { checked: 2, stalePages: [], staleSources: [], notCompiled: 1 }, sources: [], pages: [] });
  });

  it('names the pages and sources that moved, with the rows and pages a draft is written from', async () => {
    const folder = await openLibraryFolder({ ...NOW, ...PAGES });
    const { check, sources, pages } = await askRoundLibrary(folder.manifest, noRevision, 'en', { scope: everything, hashes: hashesOf(NOW) });
    expect(check).toMatchObject({ checked: 2, stalePages: ['wiki/plan', 'wiki/terms'], staleSources: [TERMS, PLAN] });
    expect(sources.map(({ path, name, state }) => [path, name, state])).toEqual([[TERMS, 'terms.md', 'stale'], [PLAN, 'plan.md', 'stale']]);
    expect(pages.map(({ slug }) => slug)).toEqual(['wiki/plan', 'wiki/terms']);
  });

  it('keeps to the folders it names, and a folder name is no prefix', async () => {
    const folder = await openLibraryFolder({ ...NOW, ...PAGES });
    const ask = (paths: string[]) => askRoundLibrary(folder.manifest, noRevision, 'en', { scope: { ...everything, paths }, hashes: hashesOf(NOW) });
    expect((await ask(['sources/planning'])).check).toMatchObject({ checked: 1, stalePages: ['wiki/plan'], staleSources: [PLAN] });
    expect((await ask(['sources/plan'])).check).toMatchObject({ checked: 0, staleSources: [] });
  });

  it('names of a changed source only the pages in the folder chosen', async () => {
    const folder = await openLibraryFolder({ ...NOW, ...PAGES, 'wiki/legal/plan.md': page('plan', PLAN) });
    const { check, sources } = await askRoundLibrary(folder.manifest, noRevision, 'en', { scope: { ...everything, paths: ['wiki/legal'] }, hashes: hashesOf(NOW) });
    expect(check).toMatchObject({ checked: 1, stalePages: ['wiki/legal/plan'], staleSources: [PLAN] });
    expect(sources.map((row) => row.reviewPages)).toEqual([['wiki/legal/plan']]);
  });

  it('leaves out what a service sent when it watches a person’s own documents', async () => {
    const folder = await openLibraryFolder({ ...NOW, ...PAGES });
    const { check } = await askRoundLibrary(folder.manifest, noRevision, 'en', { scope: { paths: [], ownDocumentsOnly: true, fromService: [TERMS] }, hashes: hashesOf(NOW) });
    expect(check!.staleSources).toEqual([PLAN]);
  });

  it('judges nothing for a service round, and gives the rows it asked for', async () => {
    const folder = await openLibraryFolder({ ...WRITTEN, ...PAGES });
    const { check, sources, pages } = await askRoundLibrary(folder.manifest, noRevision, 'en', { scope: null, hashes: hashesOf(WRITTEN), sources: [PLAN] });
    expect(check).toBeNull();
    expect(sources.map((row) => row.path)).toEqual([PLAN]);
    expect(pages).toHaveLength(2);
  });

  it('asks again of the folder as it then is when a save moved it under the question', async () => {
    const folder = await openLibraryFolder({ ...WRITTEN, ...PAGES });
    const before = folder.manifest();
    await folder.save({ 'wiki/new.md': page('new', PLAN) });
    let held = before;
    // The page takes the saved revision only when told; the round asks again then, not on a timer.
    const revisionPast = vi.fn(async () => { held = folder.manifest(); return true; });
    const { check } = await askRoundLibrary(() => held, revisionPast, 'en', { scope: everything, hashes: hashesOf(WRITTEN) });
    expect(revisionPast).toHaveBeenCalledTimes(1);
    expect(check!.checked).toBe(3);
  });

  it('fails without a folder', async () => {
    await expect(askRoundLibrary(() => null, noRevision, 'en', { scope: null, hashes: new Map() })).rejects.toThrow('no-manifest');
  });
});
