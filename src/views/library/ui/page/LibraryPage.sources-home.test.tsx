import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

/** 54 sources in five first-level folders, 14 with a wiki page. */
const FOLDERS = ['decks', 'contracts', '회의록', 'research', 'inbox'] as const;
const PER_FOLDER = [16, 12, 10, 9, 7] as const;
const WRITTEN_PER_FOLDER = [6, 4, 2, 2, 0] as const;
const TOTAL = PER_FOLDER.reduce((sum, count) => sum + count, 0);

const wikiPage = (title: string, path: string, body: string) => [
  '---', `title: ${title}`, 'created_by: agent:claude', 'compiled_at: 2026-09-10', 'sources:', `  - ${path}`,
  'source_hash:', `  ${path}: ${createHash('sha256').update(body).digest('hex')}`, 'status: draft', 'summary: One decision.', '---', '',
  '## Summary', '', 'One decision.', '', '## Facts', '', `- A figure. [[src:${path}#p1]]`, '', '## Decisions', '', '## Open questions', '', '## Not in sources', '',
].join('\n');

function buildVault(): Record<string, string> {
  const files: Record<string, string> = { 'project.md': '---\nkind: project\nslug: home-demo\ntitle: Home demo\n---\n\n# Home demo\n' };
  FOLDERS.forEach((folder, f) => {
    for (let i = 0; i < PER_FOLDER[f]!; i += 1) {
      const path = `sources/${folder}/note-${String(i + 1).padStart(2, '0')}.md`;
      const body = `# ${folder} ${i + 1}\n\nOne decision, one figure.\n`;
      files[path] = body;
      if (i < WRITTEN_PER_FOLDER[f]!) files[`wiki/${f}-${i + 1}.md`] = wikiPage(`${folder} page ${i + 1}`, path, body);
    }
  });
  return files;
}

async function openSources() {
  const page = await openLibrary({ files: buildVault(), address: '/en/library/?tab=sources', width: 1920 });
  await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'nothing-open'));
  await waitFor(() => expect(screen.queryByTestId('library-source-states-checking')).toBeNull());
  await screen.findByTestId('sources-meta');
  await screen.findAllByTestId('sources-row');
  return page;
}

const listRows = () => screen.getByTestId('library-source-list').querySelectorAll('li > button[data-row-index]');

describe('the Sources home', () => {
  it('narrows the list to a pressed row’s folder with a chip, and Escape or the chip gives both back', async () => {
    await openSources();
    const overview = screen.getByTestId('sources-overview');
    expect(within(overview).getAllByTestId('sources-row')).toHaveLength(FOLDERS.length);
    await waitFor(() => expect(listRows()).toHaveLength(TOTAL));
    // Rows sort by what waits, most first: decks waits 10 of 16.
    const first = within(overview).getAllByTestId('sources-row')[0]!;
    expect(first).toHaveAttribute('data-key', 'folder:decks');
    press(first);
    await waitFor(() => expect(first).toHaveAttribute('data-picked', ''));
    expect(screen.getByTestId('library-source-group-chip')).toHaveTextContent('Folder: decks');
    await waitFor(() => expect(listRows()).toHaveLength(PER_FOLDER[0]));
    expect(within(overview).getAllByTestId('sources-panel-file')).toHaveLength(PER_FOLDER[0] - WRITTEN_PER_FOLDER[0]);

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('library-source-group-chip')).toBeNull());
    await waitFor(() => expect(listRows()).toHaveLength(TOTAL));
    expect(first).not.toHaveAttribute('data-picked');

    press(first);
    press(await screen.findByTestId('library-source-group-chip'));
    await waitFor(() => expect(listRows()).toHaveLength(TOTAL));
    expect(first).not.toHaveAttribute('data-picked');
  });

  it('opens a file the panel names in the reader, marked in the list', async () => {
    await openSources();
    press(within(screen.getByTestId('sources-overview')).getAllByTestId('sources-panel-file')[0]!);
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'source'));
    expect(screen.queryByTestId('sources-overview')).toBeNull();
    expect(screen.getByTestId('library-source-list').querySelectorAll('[aria-current="true"]')).toHaveLength(1);
  });

  it('says so when a picked folder is renamed on disk, and shows every source again', async () => {
    const page = await openSources();
    press(document.querySelector<HTMLElement>('[data-testid="sources-row"][data-key="folder:inbox"]')!);
    await waitFor(() => expect(screen.getByTestId('library-source-group-chip')).toHaveTextContent('Folder: inbox'));
    const moved: Record<string, string> = {};
    for (const path of [...page.bridge.files.keys()].filter((file) => file.startsWith('sources/inbox/'))) {
      moved[path.replace('sources/inbox/', 'sources/inbox-archive/')] = page.bridge.text(path)!;
      page.bridge.files.delete(path);
    }
    page.bridge.writeFiles(moved);
    expect(await screen.findByTestId('sources-pick-gone')).toHaveTextContent('inbox is no longer in sources/. Showing all sources.');
    expect(screen.queryByTestId('library-source-group-chip')).toBeNull();
    await waitFor(() => expect(listRows()).toHaveLength(TOTAL));
  });
});

describe('a switch between Wiki and Sources', () => {
  const home = () => screen.getByTestId('library-index-home');
  const state = () => screen.getByTestId('library-page').getAttribute('data-library-state');
  const files = { 'sources/policy.md': '# Policy\n', 'wiki/refunds.md': '# Refunds\n' };

  it('lands focus on the new place, where a key still held presses nothing', async () => {
    await openLibrary({ files, address: '/en/library/?tab=sources' });
    press((await screen.findAllByRole('button', { name: /policy\.md/ }))[0]!);
    await waitFor(() => expect(state()).toBe('source'));
    press(screen.getByTestId('library-sources-back'));
    await screen.findByTestId('library-wiki');
    expect(home()).toHaveFocus();
    expect(fireEvent.keyDown(home(), { key: 'Enter', repeat: true }), 'the held key pressed the home row').toBe(false);
    fireEvent.keyUp(window, { key: 'Enter' });
    expect(fireEvent.keyDown(home(), { key: 'Enter' })).toBe(true);
    expect(state()).toBe('source');
  });

  it('lands on the first match when the search named the other place', async () => {
    await openLibrary({ files, address: '/en/library/?tab=wiki' });
    fireEvent.change(await screen.findByTestId('library-search'), { target: { value: 'policy' } });
    press(await screen.findByTestId('library-search-other-half'));
    await waitFor(() => expect(screen.getByTestId('library-source-list').querySelector('[data-row-index="0"]')).toHaveFocus());
  });
});
