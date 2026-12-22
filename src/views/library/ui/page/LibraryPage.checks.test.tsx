import { openLibrary, press, prompted, type LibraryPage } from '@/tests/helpers/library-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

/** The Wiki place, from wherever the Library opened. */
async function openWikiPlace() {
  await waitFor(() => expect(screen.queryByTestId('library-wiki') ?? screen.queryByTestId('library-sources-back') ?? screen.queryByTestId('library-place-wiki')).not.toBeNull());
  const back = screen.queryByTestId('library-sources-back');
  const header = screen.queryByTestId('library-place-wiki');
  if (back) press(back);
  else if (header && header.getAttribute('aria-checked') !== 'true') press(header);
  await screen.findByTestId('library-wiki');
}

const wikiPage = (title: string) => `---\ntitle: ${title}\ncreated_by: agent:claude\ncompiled_at: 2026-09-06T10:00:00Z\nsources:\n  - sources/architecture.docx\nsource_hash:\n  sources/architecture.docx: 3b1f0a00000000000000000000000000000000000000000000000000000000ab\nstatus: draft\nsummary: ${title}.\n---\n\n## Summary\n\n${title}.\n\n## Facts\n\n- A fact. [[src:sources/architecture.docx#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`;
const CHECK_FILES = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n',
  'sources/architecture.docx': 'Architecture evidence\n',
  'wiki/alpha.md': wikiPage('Alpha'),
  'wiki/beta.md': wikiPage('Beta'),
  'wiki/gamma.md': wikiPage('Gamma'),
};

/** Presses Check the wiki, waits for the agent to hold the brief, puts the conversation away and goes back to the Library home. */
async function startCheck(): Promise<LibraryPage> {
  const page = await openLibrary({ files: CHECK_FILES });
  await openWikiPlace();
  press(await screen.findByTestId('library-open-report'));
  press(await screen.findByTestId('library-check-report-lint'));
  await prompted(page.bridge);
  // Below 1280 the opened conversation is drawn over the page, so a person puts it away first.
  press(within(await screen.findByTestId('library-agent-dock')).getByTestId('acp-dock-close'));
  await waitFor(() => expect(screen.getByTestId('library-agent-dock-frame')).toHaveAttribute('data-dock-state', 'put-away'));
  const library = screen.getByTestId('library-page');
  press(screen.getByTestId('library-index-home'));
  await waitFor(() => expect(library).toHaveAttribute('data-library-state', 'nothing-open'));
  return page;
}

describe('a wiki check keeps running away from the Library', () => {
  it('stops from the card elsewhere and writes nothing to the wiki log', async () => {
    const page = await startCheck();
    await page.away();
    const writesBefore = page.bridge.writes.length;
    press(await screen.findByTestId('work-run-stop'));
    await waitFor(() => expect(screen.queryByTestId('work-run-card')).toBeNull());
    await waitFor(() => expect(page.bridge.lines('session/cancel')).toHaveLength(1));
    expect(page.bridge.named('acp_stop')).toEqual([]);
    await page.back();
    press(await screen.findByTestId('library-open-report'));
    await waitFor(() => expect(screen.getByTestId('library-check-lede')).toHaveTextContent('You stopped this check. Nothing was reported, and no file was changed.'));
    expect(page.bridge.writes.slice(writesBefore).map((write) => write.path)).not.toContain('wiki/_log.md');
  });
});

describe('a long kind of finding in the check report', () => {
  it('keeps the rows already shown on Show more and moves focus to the first new one', async () => {
    const pages = Object.fromEntries(Array.from({ length: 25 }, (_, index) => [`wiki/page-${index}.md`, `# Page ${index}\n`]));
    await openLibrary({ files: { 'project.md': CHECK_FILES['project.md'], ...pages } });
    await openWikiPlace();
    press(await screen.findByTestId('library-open-report'));
    const more = (await screen.findAllByTestId('library-structural-show-more'))[0]!;
    const group = more.closest<HTMLElement>('[data-testid="library-structural-group"]')!;
    const rows = () => within(group).getAllByTestId('library-structural-finding');
    const before = rows();
    press(more);
    await waitFor(() => expect(rows().length).toBeGreaterThan(before.length));
    expect(rows().slice(0, before.length)).toEqual(before);
    expect(rows()[before.length]).toContainElement(document.activeElement as HTMLElement);
  });
});
