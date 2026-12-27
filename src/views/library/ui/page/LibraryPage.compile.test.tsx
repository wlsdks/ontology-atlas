import { openLibrary, press, prompted, type LibraryPage } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import en from '@/messages/en.json';
import { compileTurnFiles, compileTurnMtime } from '@/tests/helpers/compile-turn-player';
import { playCompileTurn } from '@/tests/helpers/library-compile-turn';

const PROJECT = '---\nkind: project\nslug: launch\ntitle: Launch\n---\n\n# Launch\n';

/** The text of the first request the agent received. */
const promptText = (page: LibraryPage) => JSON.stringify(page.bridge.requests[0] ?? null);

/** The Wiki place, from wherever the Library opened. */
async function openWikiPlace() {
  await waitFor(() => expect(screen.queryByTestId('library-wiki') ?? screen.queryByTestId('library-sources-back') ?? screen.queryByTestId('library-place-wiki')).not.toBeNull());
  const back = screen.queryByTestId('library-sources-back');
  const header = screen.queryByTestId('library-place-wiki');
  if (back) press(back);
  else if (header && header.getAttribute('aria-checked') !== 'true') press(header);
  await screen.findByTestId('library-wiki');
}

describe('a Compile door sends exactly the sources it names', () => {
  const NAMED = Array.from({ length: 16 }, (_, index) => `sources/doc-${String(index + 1).padStart(2, '0')}.md`);
  const FILES = { 'project.md': PROJECT, ...Object.fromEntries(NAMED.map((path, index) => [path, `# Document ${index + 1}\n\nBody ${index + 1}.\n`])) };

  it("sends the band's next ten, and the vault log records those ten once the turn completes", async () => {
    const page = await openLibrary({ width: 1440, files: FILES });
    const band = await screen.findByTestId('library-progress');
    const next = within(band).getByTestId('library-progress-continue');
    expect(next).toHaveTextContent('Write wiki pages for the next 10');
    expect(screen.getByTestId('sources-panel-foot')).toHaveTextContent('6 more besides these.');
    press(next);
    await prompted(page.bridge);
    for (const path of NAMED.slice(0, 10)) expect(promptText(page), path).toContain(path);
    for (const path of NAMED.slice(10)) expect(promptText(page), path).not.toContain(path);
    // One list, a row for each of the ten; the index beside it repeats none of their states.
    await waitFor(() => expect(screen.getAllByTestId('library-writing-row').map((row) => row.dataset.path)).toEqual(NAMED.slice(0, 10)));
    expect(screen.getByTestId('library-writing-more')).toHaveTextContent('6 more sources are waiting');
    expect(within(screen.getByTestId('library-source-list')).queryAllByTestId(/^library-source-(running|no-page)/)).toEqual([]);

    page.bridge.agent.read();
    page.bridge.agent.wait();
    const allow = await screen.findByTestId('talk-permission-allow');
    // The card keeps Allow disabled until the turn's review answers.
    await waitFor(() => expect(allow).toBeEnabled());
    press(allow);
    await waitFor(() => expect(page.bridge.agent.phase).toBe('approved'));
    page.bridge.agent.write();
    page.bridge.agent.finish();
    await waitFor(() => expect(page.bridge.text('wiki/_log.md') ?? '').toContain('compile |'));
    const log = page.bridge.text('wiki/_log.md')!;
    for (const path of NAMED.slice(0, 10)) expect(log, path).toContain(path);
    for (const path of NAMED.slice(10)) expect(log, path).not.toContain(path);
  });

  it('keeps the conversation shut where it would cover the list, and opens it for a permission', async () => {
    const page = await openLibrary({ width: 1040, files: FILES });
    press(await screen.findByTestId('library-progress-continue'));
    await prompted(page.bridge);
    const dock = () => screen.getByTestId('library-agent-dock-frame').dataset.dockState;
    expect(dock()).toBe('put-away');
    await waitFor(() => expect(screen.getByTestId('library-writing-stop')).toBeEnabled());
    page.bridge.agent.read();
    page.bridge.agent.wait();
    await screen.findByTestId('talk-permission-card');
    await waitFor(() => expect(dock()).toBe('open'));
  });

  it("sends a source's own Write wiki page with that source alone", async () => {
    const page = await openLibrary({ files: FILES });
    press(await within(await screen.findByTestId('library-source-list')).findByRole('button', { name: /^doc-12\.md/ }));
    press(await screen.findByTestId('library-source-compile'));
    await prompted(page.bridge);
    expect(promptText(page)).toContain('sources/doc-12.md');
    for (const path of NAMED.filter((path) => path !== 'sources/doc-12.md')) expect(promptText(page), path).not.toContain(path);
  });
});

describe('Compile and Check the wiki open the agent dock', () => {
  const FILES = {
    'project.md': PROJECT,
    'sources/architecture.docx': 'PK architecture\n',
    'sources/design-system.pdf': '%PDF-1.7 design system\n',
    'sources/features.html': '<html>features</html>\n',
    'sources/release-dates.csv': 'date,name\n2026-09-05,launch\n',
    'wiki/notes.md': '---\ntitle: Reader notes\ncreated_by: human\nsources: []\nstatus: draft\n---\n\n## Summary\n\nNotes to read while the four sources await write-ups.\n\n## Facts\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n',
  };
  const disclosure = () => screen.queryAllByText(/Atlas does not record that traffic/);

  it('prints the provider disclosure once, under the Write wiki page press in How to use, and nowhere else', async () => {
    await openLibrary({ files: FILES });
    await openWikiPlace();
    for (const id of ['library-stage', 'library-stage-transfer', 'library-transfer']) expect(screen.queryByTestId(id)).toBeNull();
    expect(disclosure()).toHaveLength(0);
    press(screen.getByTestId('library-open-sources'));
    const band = await screen.findByTestId('library-progress');
    within(band).getByTestId('library-progress-continue');
    expect(within(band).queryByTestId('library-transfer')).toBeNull();
    expect(disclosure()).toHaveLength(0);

    await openWikiPlace();
    press(await screen.findByTestId('library-wiki-wiki/notes'));
    await screen.findByTestId('library-reader');
    expect(screen.queryByTestId('library-transfer')).toBeNull();
    expect(disclosure()).toHaveLength(0);
    press(screen.getByTestId('library-open-sources'));
    press(await screen.findByTestId('library-source-sources/architecture.docx'));
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'source'));
    expect(screen.queryByTestId('library-stage')).toBeNull();
    expect(screen.queryByTestId('library-transfer')).toBeNull();
    expect(disclosure()).toHaveLength(0);

    press(screen.getByTestId('library-guide-open'));
    const guide = await screen.findByTestId('library-guide-popover');
    // Titled as its door, with no lede restating that title and no file-format codes.
    expect(within(guide).getByRole('heading', { level: 2 })).toHaveTextContent(/^How to use$/);
    expect(within(guide).queryByTestId('library-guide-lede')).toBeNull();
    expect(guide.textContent).not.toMatch(/\bMD\b|\bDOCX\b|\bPDF\b/);
    expect(within(guide).getByTestId('library-stage-gather')).toHaveTextContent('4 sources');
    // One sentence, under the press that starts the traffic it describes.
    const provider = within(within(guide).getByTestId('library-stage-compile')).getByTestId('library-stage-provider');
    expect(provider).toHaveTextContent('Atlas does not record that traffic');
    expect(
      within(guide).getByTestId('library-stage-compile-button').compareDocumentPosition(provider) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(disclosure()).toHaveLength(1);
    // Where sources live and what adding does are one row now, beside when an agent reads them.
    expect(within(guide).getByTestId('library-usage-rows').querySelectorAll('li')).toHaveLength(2);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('library-guide-popover')).toBeNull());
  });

  it('carries the compile request into the dock, naming the runtime it will use', async () => {
    const page = await openLibrary({ files: FILES });
    await openWikiPlace();
    press(screen.getByTestId('library-open-sources'));
    press(await screen.findByTestId('library-progress-continue'));
    const dock = await screen.findByTestId('library-agent-dock');
    expect(dock).toHaveAttribute('data-agent-request-kind', 'compile');
    await waitFor(() => expect(dock).toHaveTextContent(page.bridge.agent.name));
  });

  it('carries a lint request into the dock from Check the wiki', async () => {
    const wikiPage = (body: string, source: string) => `---\ntitle: ${body}\ncreated_by: agent:claude\ncompiled_at: 2026-09-06T10:00:00Z\nsources:\n  - ${source}\nsource_hash:\n  ${source}: 3b1f0a00000000000000000000000000000000000000000000000000000000ab\nstatus: draft\nsummary: ${body}.\n---\n\n## Summary\n\n${body}.\n\n## Facts\n\n- A fact. [[src:${source}#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`;
    const page = await openLibrary({ files: {
      'project.md': PROJECT,
      'sources/architecture.docx': 'PK architecture\n',
      'sources/release-dates.csv': 'date,name\n2026-09-05,launch\n',
      'wiki/_log.md': '# Wiki log\n\n## [2026-09-06T09:05:00Z] compile | sources/architecture.docx → architecture (new) | agent:claude\n## [2026-09-06T09:40:00Z] lint | disagreement 0 · superseded 1 | agent:claude\n',
      'wiki/architecture.md': wikiPage('Architecture', 'sources/architecture.docx'),
      'wiki/release-dates.md': wikiPage('Release dates', 'sources/release-dates.csv'),
    } });
    await openWikiPlace();
    press(await screen.findByTestId('library-open-report'));
    press(await screen.findByTestId('library-check-report-lint'));
    const dock = await screen.findByTestId('library-agent-dock');
    expect(dock).toHaveAttribute('data-agent-request-kind', 'lint');
    await waitFor(() => expect(dock).toHaveTextContent(page.bridge.agent.name));
  });
});

describe('local Compile carries existing Wiki context safely', () => {
  const FILES = compileTurnFiles('records');
  const SOURCE = 'sources/records.md';
  const WIKI = 'wiki/records.md';
  const NOTE = 'HC-CEDAR-483';
  const RETAINED = 'wiki/answers/saved-question.md';
  const ENDPOINT = { baseUrl: 'http://127.0.0.1:11434/v1', model: 'probe-model' };
  const storage = { 'ontology-atlas:local-endpoint': JSON.stringify(ENDPOINT), 'ontology-atlas:compile-brain': 'local' };

  /** Presses the band's Write from the Sources place, after the page itself was opened when `selectPage`. */
  async function compileLocally(selectPage = false) {
    await openWikiPlace();
    await screen.findByTestId('library-questions-open');
    if (selectPage) {
      press(await screen.findByTestId('library-wiki-wiki/records'));
      await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'wiki'));
      press(screen.getByTestId('library-index-home'));
    }
    press(await screen.findByTestId('library-open-sources'));
    const next = await screen.findByTestId('library-progress-continue');
    await waitFor(() => expect(next).toBeEnabled());
    press(next);
  }

  it.each(['claude-acp', 'codex-acp'] as const)('keeps the local choice from borrowing the available %s writer or its reader instructions', async (runtime) => {
    const page = await openLibrary({ files: { ...FILES, 'sources/00-scan.pdf': '%PDF-1.4 fixture', 'sources/z-a.md': 'First extra source.', 'sources/z-b.md': 'Second extra source.', 'sources/z-c.md': 'Outside this bounded turn.' }, runtimes: [runtime], storage, mtime: compileTurnMtime('records') });
    const player = playCompileTurn(page.bridge, 'records');
    await openWikiPlace();
    press(await screen.findByTestId('library-open-sources'));
    press(await screen.findByTestId('library-guide-open'));
    expect(await within(await screen.findByTestId('library-guide-popover')).findByTestId('library-compile-brain')).toHaveTextContent('probe-model');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('library-guide-popover')).toBeNull());
    const next = await screen.findByTestId('library-progress-continue');
    await waitFor(() => expect(next).toBeEnabled());
    press(next);
    await waitFor(() => expect(player.requests).toHaveLength(1));
    const { brief, targets } = player.requests[0]!;
    expect(targets).toEqual([SOURCE]);
    expect(brief).toContain('model:probe-model');
    expect(brief).not.toContain(`agent:${runtime}`);
    for (const tool of ['read_source_text', 'read_wiki_page', 'propose_wiki_page']) expect(brief).toContain(tool);
    for (const path of ['sources/00-scan.pdf', 'sources/z-a.md', 'sources/z-b.md', 'sources/z-c.md']) expect(brief).not.toContain(path);
    expect(page.bridge.agent.asksToStart).toBe(0);
    expect(page.bridge.writes).toEqual([]);
  });

  it('reads the current Wiki, keeps an attributed note, and writes only after Allow once', async () => {
    const page = await openLibrary({ files: FILES, runtimes: 'none', storage, mtime: compileTurnMtime('records') });
    const player = playCompileTurn(page.bridge, 'records');
    await compileLocally(true);
    await waitFor(() => expect(player.requests).toHaveLength(1));
    const card = await screen.findByTestId('library-local-compile-card');
    expect(page.bridge.text(WIKI)).toBe(FILES[WIKI]);
    expect(page.bridge.writes).toEqual([]);
    await waitFor(() => expect(within(card).getByTestId('library-local-compile-row')).toHaveAttribute('data-page-ok', 'true'));
    expect(card).toHaveTextContent(WIKI);
    expect(card).toHaveTextContent('Replaces the page already there');

    expect(within(card).getByTestId('library-local-compile-review-toggle')).toHaveAttribute('aria-expanded', 'true');
    const preview = within(card).getByTestId('library-local-compile-preview');
    const version = within(card).getByTestId('library-local-compile-version');
    const previous = within(version).getByRole('radio', { name: 'Previous page' });
    const proposed = within(version).getByRole('radio', { name: 'Proposed page' });
    expect(proposed).toBeChecked();
    const proposedText = preview.textContent;
    expect(proposedText).toBeTruthy();
    press(previous);
    await waitFor(() => expect(previous).toBeChecked());
    expect(preview.textContent).toBe(FILES[WIKI]);
    press(proposed);
    await waitFor(() => expect(proposed).toBeChecked());
    expect(preview.textContent).toBe(proposedText);

    expect(player.requests[0]).toMatchObject({ vaultPath: page.bridge.root, ...ENDPOINT, targets: [SOURCE] });
    // The private note stands only in the Wiki file: the screen hands the app no page text.
    expect(JSON.stringify(player.requests[0])).not.toContain(NOTE);

    press(within(card).getByTestId('library-local-compile-allow'));
    await screen.findByTestId('library-local-compile-written');
    expect(page.bridge.writes.map((write) => write.path)).toEqual([WIKI]);
    const written = page.bridge.text(WIKI)!;
    expect(written).toBe(proposedText);
    expect(written).not.toBe(FILES[WIKI]);
    for (const kept of [NOTE, '14 days', 'Morgan', 'migrated remains unconfirmed']) expect(written).toContain(kept);
    expect(page.bridge.text(SOURCE)).toBe(FILES[SOURCE]);
    expect(page.bridge.text(RETAINED)).toBe(FILES[RETAINED]);
    expect(page.bridge.agent.asksToStart).toBe(0);

    press(screen.getByRole('button', { name: en.library.localCompile.back }));
    await waitFor(() => expect(screen.queryByTestId('library-local-review')).toBeNull());
    // Writing starts from the Sources band with nothing open, so the review returns there.
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'nothing-open'));
  });

  it('refuses a Wiki correction made after the consent card inside the same timestamp', async () => {
    const page = await openLibrary({ files: FILES, runtimes: 'none', storage, mtime: compileTurnMtime('records') });
    const player = playCompileTurn(page.bridge, 'records');
    await compileLocally();
    await waitFor(() => expect(player.requests).toHaveLength(1));
    await screen.findByTestId('library-local-compile-card');
    const mtime = page.bridge.mtimes.get(WIKI);
    const correction = `${FILES[WIKI]}\nHuman correction made while the consent card was open.\n`;
    page.bridge.replaceInPlace(WIKI, correction);
    press(screen.getByTestId('library-local-compile-allow'));
    await screen.findByTestId('library-local-compile-failed');
    expect(page.bridge.text(WIKI)).toBe(correction);
    expect(page.bridge.mtimes.get(WIKI)).toBe(mtime);
    expect(page.bridge.text(SOURCE)).toBe(FILES[SOURCE]);
    expect(page.bridge.writes).toEqual([]);
    expect([...page.bridge.named('write_vault_text_file'), ...page.bridge.named('create_vault_text_file')]).toEqual([]);
  });
});
