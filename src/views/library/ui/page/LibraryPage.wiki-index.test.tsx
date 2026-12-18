import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const SHARED_SOURCE = 'sources/shared.md';
const SHARED_BODY = '# Shared\n\nOne figure.\n';
const SHARED_HASH = createHash('sha256').update(SHARED_BODY).digest('hex');

function wikiPage(title: string, sources: readonly string[], compiledAt: string, { sections = true } = {}): string {
  return [
    '---', `title: ${title}`, 'created_by: agent:claude', `compiled_at: ${compiledAt}`,
    sources.length ? 'sources:' : 'sources: []', ...sources.map((path) => `  - ${path}`),
    sources.length ? 'source_hash:' : 'source_hash: {}', ...sources.map((path) => `  ${path}: ${SHARED_HASH}`),
    'status: draft', 'summary: What it commits to.', '---', '', '## Summary', '', 'One decision.', '', '## Facts', '',
    sources.length ? `- A figure. [[src:${sources[0]}#p1]]` : '', '', '## Decisions', '', '## Open questions', '',
    ...(sections ? ['## Not in sources', ''] : []),
  ].join('\n');
}
const daysAgo = (days: number) => new Date(Date.UTC(2026, 11, 18) - days * 86_400_000).toISOString().replace(/\.\d+Z$/, 'Z');

/** Sixty pages: answers, a sub-folder, pages from one, several and no source, long Hangul and NFD titles. */
function sixtyPages(): Record<string, string> {
  const files: Record<string, string> = { 'project.md': '---\nkind: project\nslug: index-demo\ntitle: Index demo\n---\n\n# Index demo\n', [SHARED_SOURCE]: SHARED_BODY };
  const longKo = '야간 근무 일정과 교대 규칙, 그리고 예외 처리 절차를 한 번에 정리한 아주 긴 제목';
  for (let i = 0; i < 49; i += 1) {
    const title = i % 7 === 0 ? `${longKo} ${i}` : i % 7 === 1 ? `회의록 정리 ${i}`.normalize('NFD') : `Carrier terms ${i}`;
    files[`wiki/page-${i}.md`] = wikiPage(title, [SHARED_SOURCE], daysAgo(i * 0.5), { sections: i % 11 !== 5 });
  }
  for (let i = 0; i < 5; i += 1) files[`wiki/synthesis-${i}.md`] = wikiPage(`Synthesis ${i}`, [SHARED_SOURCE, `sources/other-${i}.md`], daysAgo(i));
  for (let i = 0; i < 5; i += 1) files[`sources/other-${i}.md`] = SHARED_BODY;
  files['wiki/glossary.md'] = wikiPage('Glossary', [], daysAgo(9));
  files['wiki/meetings/kickoff.md'] = wikiPage('Kickoff meeting', [SHARED_SOURCE], daysAgo(2));
  files['wiki/meetings/review.md'] = wikiPage('Quarter review meeting', [SHARED_SOURCE], daysAgo(40));
  for (let i = 0; i < 3; i += 1) files[`wiki/answers/answer-${i}.md`] = wikiPage(`Saved answer ${i}`, [SHARED_SOURCE], daysAgo(i));
  return files;
}

async function openWiki(files: Record<string, string>) {
  const page = await openLibrary({ files, address: '/en/library/?tab=wiki', width: 1920 });
  await waitFor(() => expect(screen.getByTestId('wiki-index').querySelector('[data-index-row]')).not.toBeNull());
  return page;
}

describe("the Wiki column is the wiki's index", () => {
  it('draws no shelf word in the column', async () => {
    await openWiki(sixtyPages());
    expect(screen.getByTestId('library-index').textContent).not.toMatch(/off-template|Source review needed|Source not checked/);
  });

  it('says once that an open page left wiki/, and clears the selection', async () => {
    const page = await openWiki(sixtyPages());
    press(await screen.findByTestId('library-wiki-wiki/answers/answer-0'));
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'wiki'));
    page.bridge.files.delete('wiki/answers/answer-0.md');
    page.bridge.writeFiles({});
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'nothing-open'));
    await waitFor(() => expect([...document.querySelectorAll('[data-sonner-toast]')].filter((toast) => toast.textContent?.includes('Saved answer 0 is no longer in wiki/'))).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('library-wiki-wiki/answers/answer-0')).toBeNull());
  });

  it('shows five a group past 200 pages, one group alone on Show all, and the index again on Escape', async () => {
    const count = 250;
    const files: Record<string, string> = { 'project.md': '---\nkind: project\nslug: index-scale\ntitle: Index scale\n---\n\n# Index scale\n', [SHARED_SOURCE]: SHARED_BODY };
    for (let i = 0; i < count; i += 1) files[`wiki/p${i}.md`] = wikiPage(`Page ${i}`, [SHARED_SOURCE], daysAgo(1));
    await openWiki(files);
    await waitFor(() => expect(screen.getByTestId('library-wiki-count')).toHaveTextContent(String(count)));
    const index = screen.getByTestId('wiki-index');
    const showAll = await within(index).findByRole('button', { name: `Show all ${count}` });
    const perGroup: Record<string, number> = {};
    for (const row of index.querySelectorAll('[data-index-frame][data-current] [data-index-row]')) {
      const group = row.closest('[data-index-group]')?.getAttribute('data-index-group') ?? '';
      perGroup[group] = (perGroup[group] ?? 0) + 1;
    }
    expect(Object.keys(perGroup).length).toBeGreaterThan(0);
    expect(Object.values(perGroup).every((rows) => rows <= 5)).toBe(true);
    press(showAll);
    await waitFor(() => expect(index).toHaveAttribute('data-state', 'alone'));
    expect(index.querySelector('[data-index-chip]')).not.toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(index).toHaveAttribute('data-state', 'index'));
  });
});
