import { isSettled, libraryModelOf, openLibraryFolder, renderLibraryModel, sha256Of, type LibraryFolder } from '@/tests/helpers/library-through-rust';
import { waitFor } from '@/tests/helpers/wait-for';
import { describe, expect, it } from 'vitest';

import type { LibraryUiModel } from './use-library-model';

const PLAN = 'sources/plan.md';
const PLAN_TEXT = '# Plan\n\nDelivery is in September.\n';
/** A sentence only a page body holds: no summary, problem or title repeats it. */
const BODY_ONLY = 'The quarry ledger stays in the north annex.';

interface PageParts { link?: string; extra?: string; sources?: Record<string, string> }

function page({ link = '', extra = '', sources = { [PLAN]: sha256Of(PLAN_TEXT) } }: PageParts = {}) {
  const paths = Object.keys(sources);
  return `---
title: Delivery plan
created_by: agent:test
compiled_at: 2025-06-10T00:00:00Z
sources: [${paths.join(', ')}]
source_hash:
${paths.map((path) => `  ${path}: ${sources[path]}`).join('\n')}
status: draft
summary: The delivery date.
${extra}---
## Summary
The delivery plan. ${link}
## Facts
- Delivery is in September. [[src:${paths[0]}#l1]]
## Decisions
## Open questions
- ${BODY_ONLY}
## Not in sources
`;
}

const statesOf = (model: LibraryUiModel) => Object.fromEntries(model.sources.map((row) => [row.path, row.state]));
const codesOf = (model: LibraryUiModel, slug: string) => model.verdicts.get(slug)?.problems.map((problem) => problem.code);
const hashed = (folder: LibraryFolder) =>
  folder.calls.filter((call) => call.command === 'hash_vault_files').flatMap((call) => call.args.relativePaths as string[]);

async function drawn(folder: LibraryFolder) {
  const view = renderLibraryModel(folder);
  await waitFor(() => expect(isSettled(view.result.current)).toBe(true));
  return view;
}

describe('what became of a source', () => {
  it('is checking until its hash is known, and never compiled before', async () => {
    const folder = await openLibraryFolder({ [PLAN]: PLAN_TEXT, 'wiki/plan.md': page() });
    const letThrough = folder.hold('hash_vault_files');
    const { result } = renderLibraryModel(folder);
    expect(statesOf(result.current)).toEqual({ [PLAN]: 'checking' });
    expect(result.current.wikiPages.map(({ slug }) => slug)).toEqual(['wiki/plan']);
    await waitFor(() => expect(result.current.verdicts.get('wiki/plan')?.ok).toBe(true));
    expect(statesOf(result.current)).toEqual({ [PLAN]: 'checking' });
    expect(result.current.progress).toMatchObject({ compiled: 0, percent: 0 });
    await letThrough();
    await waitFor(() => expect(statesOf(result.current)).toEqual({ [PLAN]: 'compiled' }));
    expect(result.current.hashes.get(PLAN)).toBe(sha256Of(PLAN_TEXT));
  });

  it('counts each state as the screens print them', async () => {
    const { model } = await libraryModelOf(
      {
        [PLAN]: PLAN_TEXT,
        'sources/changed.md': 'New words.\n',
        'sources/locked.md': 'Nobody can open this.\n',
        'sources/new.md': 'No page cites this.\n',
        'sources/empty.md': '',
        'wiki/plan.md': page(),
        'wiki/changed.md': page({ sources: { 'sources/changed.md': sha256Of('Old words.\n') } }),
        'wiki/locked.md': page({ sources: { 'sources/locked.md': 'f'.repeat(64) } }),
      },
      { unreadable: ['sources/locked.md'] },
    );
    expect(statesOf(model)).toEqual({
      [PLAN]: 'compiled', 'sources/changed.md': 'stale', 'sources/locked.md': 'unreadable', 'sources/new.md': 'not-compiled', 'sources/empty.md': 'not-compiled',
    });
    expect(model).toMatchObject({ needsCompileCount: 2, notCompiledCount: 1, staleCount: 1, partialCount: 0 });
  });

  it('hashes an unchanged file once, however often the Library is left and entered, and a changed one again', async () => {
    const folder = await openLibraryFolder({ [PLAN]: PLAN_TEXT, 'sources/other.md': 'Other.\n', 'wiki/plan.md': page({ sources: { [PLAN]: sha256Of(PLAN_TEXT), 'sources/other.md': sha256Of('Other.\n') } }), 'wiki/_log.md': `## [2026-11-19T01:00:00Z] compile | ${PLAN}, sources/other.md → plan (new) | agent:claude\n` });
    const first = await drawn(folder);
    expect(hashed(folder).sort()).toEqual(['sources/other.md', PLAN]);
    first.unmount();

    const { result, redraw } = renderLibraryModel(folder);
    expect(statesOf(result.current)).toEqual({ [PLAN]: 'compiled', 'sources/other.md': 'compiled' });
    await folder.save({ 'sources/other.md': 'Other words.\n' });
    redraw();
    await waitFor(() => expect(statesOf(result.current)).toEqual({ [PLAN]: 'compiled', 'sources/other.md': 'stale' }));
    expect(hashed(folder).sort()).toEqual(['sources/other.md', 'sources/other.md', PLAN]);
  });
});

describe('what is wrong with a page', () => {
  it('follows the source it cites, when the source leaves and comes back', async () => {
    const folder = await openLibraryFolder({ [PLAN]: PLAN_TEXT, 'wiki/plan.md': page() });
    const { result, redraw } = await drawn(folder);
    expect(result.current.verdicts.get('wiki/plan')?.ok).toBe(true);

    await folder.save({ [PLAN]: null });
    redraw();
    await waitFor(() => expect(codesOf(result.current, 'wiki/plan')).toEqual(['citation-target-missing']));
    await folder.save({ [PLAN]: PLAN_TEXT });
    redraw();
    await waitFor(() => expect(result.current.verdicts.get('wiki/plan')?.ok).toBe(true));
  });

  it('follows the page it links, when that page is deleted and made again', async () => {
    const detail = page({ link: '[[wiki/plan]]' });
    const folder = await openLibraryFolder({ [PLAN]: PLAN_TEXT, 'wiki/plan.md': page({ link: '[[wiki/detail]]' }), 'wiki/detail.md': detail });
    const { result, redraw } = await drawn(folder);
    expect(codesOf(result.current, 'wiki/plan')).toEqual([]);

    await folder.save({ 'wiki/detail.md': null });
    redraw();
    await waitFor(() => expect(codesOf(result.current, 'wiki/plan')).toContain('dangling-wikilink'));
    expect(result.current.pageFacts.has('wiki/detail')).toBe(false);
    expect(result.current.verdicts.has('wiki/detail')).toBe(false);
    await folder.save({ 'wiki/detail.md': detail });
    redraw();
    await waitFor(() => expect(codesOf(result.current, 'wiki/plan')).toEqual([]));
    await waitFor(() => expect(result.current.pageFacts.has('wiki/detail')).toBe(true));
  });

  it('follows the concept it describes, as validate_wiki does', async () => {
    const folder = await openLibraryFolder({
      [PLAN]: PLAN_TEXT,
      'wiki/plan.md': page({ extra: 'describes:\n  - capabilities/login\n' }),
      'capabilities/login.md': '---\nkind: capability\ntitle: Login\n---\nA person signs in.\n',
    });
    const { result, redraw } = await drawn(folder);
    expect(result.current.verdicts.get('wiki/plan')?.ok).toBe(true);
    await folder.save({ 'capabilities/login.md': null });
    redraw();
    await waitFor(() => expect(codesOf(result.current, 'wiki/plan')).toEqual(['describes-target-missing']));
    expect(result.current.structural.blockingPageCount).toBe(1);
  });

  it('follows its own text, with the version it was read from', async () => {
    const folder = await openLibraryFolder({ [PLAN]: PLAN_TEXT, 'wiki/plan.md': page() });
    const { result, redraw } = await drawn(folder);
    const before = result.current.pageFacts.get('wiki/plan')!.mtime;
    await folder.save({ 'wiki/plan.md': page().replace('## Decisions\n', '') });
    redraw();
    await waitFor(() => expect(codesOf(result.current, 'wiki/plan')).toEqual(['section-order']));
    expect(result.current.pageFacts.get('wiki/plan')!.mtime).toBeGreaterThan(before);
  });
});

describe('what the Library holds', () => {
  it('shows nothing of one folder while another is open', async () => {
    const first = await openLibraryFolder({ 'wiki/answer.md': page({ extra: 'description: Private first-folder text\n' }) });
    const { result, redraw } = await drawn(first);
    expect(result.current.wikiPages[0]?.summary).toBe('Private first-folder text');
    const second = await openLibraryFolder({ 'wiki/answer.md': page({ extra: 'description: Second-folder text\n' }) });
    redraw(second);
    expect(result.current.wikiPages.map((row) => row.summary)).toEqual([undefined]);
    await waitFor(() => expect(result.current.wikiPages[0]?.summary).toBe('Second-folder text'));
  });

  it('keeps no page text', async () => {
    const { model } = await libraryModelOf({ [PLAN]: PLAN_TEXT, 'wiki/plan.md': page({ extra: 'description: The delivery date.\n' }) });
    const kept = reachableStrings(model);
    expect(kept, 'the scan reached no page').toContain('The delivery date.');
    expect(kept.filter((text) => text.includes(BODY_ONLY))).toEqual([]);
  });

  it('keeps the rows it drew when a save changed none of them', async () => {
    const folder = await openLibraryFolder({ [PLAN]: PLAN_TEXT, 'wiki/plan.md': page(), 'notes/day.md': 'One.\n' });
    const { result, redraw } = await drawn(folder);
    const { sources, pagesBySlug, asked } = result.current;
    await folder.save({ 'notes/day.md': 'Two.\n' });
    redraw();
    await waitFor(() => expect(result.current.asked!.version).toBeGreaterThan(asked!.version));
    expect(result.current.sources).toBe(sources);
    expect(result.current.pagesBySlug).toBe(pagesBySlug);
  });

  it('names the last compile and lint lines of wiki/_log.md', async () => {
    const folder = await openLibraryFolder({ 'wiki/_log.md': '# Wiki log\n\n## [2026-09-06T09:05:00Z] compile | sources/a.docx → a (new) | agent:claude\n## [2026-09-06T09:40:00Z] lint | disagreement 0 | agent:claude\n' });
    const { result } = renderLibraryModel(folder);
    await waitFor(() => expect(result.current.log.lastCompile?.summary).toBe('sources/a.docx → a (new)'));
    expect(result.current.log.lastLint?.summary).toBe('disagreement 0');
  });
});

/** Every string reachable from `value` through objects, arrays, maps and sets. */
function reachableStrings(value: unknown, seen = new Set<unknown>(), out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  if (value === null || typeof value !== 'object' || seen.has(value)) return out;
  seen.add(value);
  const children = value instanceof Map ? [...value.keys(), ...value.values()] : value instanceof Set ? [...value] : Object.values(value);
  for (const child of children) reachableStrings(child, seen, out);
  return out;
}
