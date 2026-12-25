import { openLibrary, press, settle } from '@/tests/helpers/library-page-harness';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

const OLD = [
  '---', 'title: Old refunds', 'created_by: agent:claude', 'compiled_at: 2026-12-10T10:00:00Z', 'sources:', '  - sources/one.md',
  'source_hash:', `  sources/one.md: ${'f'.repeat(64)}`, 'status: draft', 'summary: Old.', '---', '', '## Summary', '', 'In short.', '', '## Facts', '',
  '- A refund takes a month.', '', '## Decisions', '', '## Open questions', '', '## Not in sources', '',
].join('\n');
const files = { 'sources/one.md': '# One\n', 'wiki/old-refunds.md': OLD };
const at = '/en/library/?tab=wiki&page=wiki/old-refunds';
const text = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Markdown editor' });
const editor = () => screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Markdown editor' });
const type = (next: string) => fireEvent.change(text(), { target: { value: next } });

afterEach(() => localStorage.clear());

describe('writing a wiki page', () => {
  it('opens at the line to mend, saves the file as typed, and drops the note once the fault is gone', async () => {
    const { bridge } = await openLibrary({ files, address: at });
    press(await screen.findByText('Fix line 19'));
    const area = await editor();
    await waitFor(() => expect(area.value.slice(area.selectionStart, area.selectionEnd)).toBe('- A refund takes a month.'));
    expect(screen.getByTestId('docs-editor-title')).toHaveTextContent('Old refunds');
    expect(screen.getByTestId('docs-editor-note')).toHaveTextContent('Line 19: this fact does not say which source it came from. Add a source');

    const mended = OLD.replace('a month.', 'a month. [[src:sources/one.md#l1]]');
    type(mended);
    expect(screen.getByTestId('docs-save-state')).toHaveTextContent('Not saved');
    press(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(bridge.text('wiki/old-refunds.md')).toBe(mended));
    await waitFor(() => expect(screen.queryByTestId('docs-editor-note')).toBeNull());
    press(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByTestId('library-wiki-title')).toHaveTextContent('Old refunds');
  });

  it('keeps words not saved through another screen, and opens the page in the editor with them', async () => {
    const page = await openLibrary({ files, address: at });
    press(await screen.findByTestId('library-wiki-edit'));
    await editor();
    type(`${OLD}More.\n`);
    await page.away();
    await page.back();
    expect((await editor()).value).toBe(`${OLD}More.\n`);
    expect(page.bridge.text('wiki/old-refunds.md')).toBe(OLD);
  });

  it('closes the editor on Escape and leaves the page open', async () => {
    await openLibrary({ files, address: at });
    press(await screen.findByTestId('library-wiki-edit'));
    fireEvent.keyDown(await editor(), { key: 'Escape' });
    expect(await screen.findByTestId('library-wiki-edit')).toBeInTheDocument();
    expect(screen.queryByTestId('docs-save-state')).toBeNull();
  });

  it('keeps the words typed while a save finishes, though the person has left by then', async () => {
    const page = await openLibrary({ files, address: at });
    const { invoke } = page.bridge;
    let finish = () => {};
    const held = new Promise<void>((resolve) => { finish = resolve; });
    page.bridge.invoke = async (command, args) => {
      const answer = await invoke(command, args);
      if (command === 'write_vault_text_file') await held;
      return answer;
    };
    press(await screen.findByTestId('library-wiki-edit'));
    await editor();
    type(`${OLD}First.\n`);
    press(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(page.bridge.text('wiki/old-refunds.md')).toBe(`${OLD}First.\n`));
    type(`${OLD}First.\nSecond.\n`);
    await page.away();
    await act(async () => { finish(); await held; });
    await settle();
    await page.back();
    expect((await editor()).value).toBe(`${OLD}First.\nSecond.\n`);
    expect(screen.queryByTestId('editor-conflict')).toBeNull();
    press(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(page.bridge.text('wiki/old-refunds.md')).toBe(`${OLD}First.\nSecond.\n`));
  });

  it('never shows the words kept for a folder in another folder of the same name', async () => {
    const shop = await openLibrary({ root: '/Users/p/shop/ontology', files, address: at });
    press(await screen.findByTestId('library-wiki-edit'));
    await editor();
    type(OLD.replace('In short.', 'The shop only.'));
    await shop.away();
    const storage = Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)!]));
    expect(JSON.stringify(storage)).toContain('The shop only.');
    const bank = await openLibrary({ root: '/Users/p/bank/ontology', files, address: at, storage });
    expect(await screen.findByTestId('library-wiki-edit')).toBeInTheDocument();
    expect(screen.queryByTestId('library-wiki-unsaved')).toBeNull();
    press(screen.getByTestId('library-wiki-edit'));
    expect((await editor()).value).toBe(OLD);
    expect(bank.bridge.writes).toEqual([]);
  });

  it('keeps the editor over a page that left the folder, and saves its words as a new page', async () => {
    const { bridge } = await openLibrary({ files: { ...files, 'wiki/other.md': OLD.replace('Old refunds', 'Other') }, address: at });
    press(await screen.findByTestId('library-wiki-edit'));
    await editor();
    type(`${OLD}Mine.\n`);
    await act(async () => {
      await bridge.invoke('remove_vault_entry', { rootPath: bridge.root, relativePath: 'wiki/old-refunds.md', over: { text: OLD } });
    });
    const gone = await screen.findByTestId('editor-gone');
    expect(gone).toHaveTextContent('The document is no longer in the folder.');
    expect(text().value).toBe(`${OLD}Mine.\n`);
    expect(screen.queryByText(/Showing the index/)).toBeNull();
    press(screen.getByRole('button', { name: 'Save as a new document' }));
    await waitFor(() => expect(bridge.text('wiki/old-refunds.md')).toBe(`${OLD}Mine.\n`));
    await waitFor(() => expect(screen.queryByTestId('editor-gone')).toBeNull());
    expect(await screen.findByTestId('docs-save-state')).toHaveTextContent('Saved');
  });

  it('keeps the page a save made anew on screen until the folder lists it', async () => {
    const { bridge } = await openLibrary({ files: { ...files, 'wiki/other.md': OLD.replace('Old refunds', 'Other') }, address: at });
    press(await screen.findByTestId('library-wiki-edit'));
    await editor();
    type(`${OLD}Mine.\n`);
    await act(async () => {
      await bridge.invoke('remove_vault_entry', { rootPath: bridge.root, relativePath: 'wiki/old-refunds.md', over: { text: OLD } });
    });
    await screen.findByTestId('editor-gone');
    const list = bridge.holdChanges();
    press(screen.getByRole('button', { name: 'Save as a new document' }));
    await waitFor(() => expect(bridge.text('wiki/old-refunds.md')).toBe(`${OLD}Mine.\n`));
    await waitFor(() => expect(screen.getByTestId('docs-save-state')).toHaveTextContent('Saved'));
    await settle();
    expect(text().value).toBe(`${OLD}Mine.\n`);
    expect(screen.queryByTestId('editor-gone')).toBeNull();
    expect(screen.getByTestId('library-wiki-count')).toHaveTextContent('1');
    await act(async () => list());
    await waitFor(() => expect(screen.getByTestId('library-wiki-count')).toHaveTextContent('2'));
    expect(text().value).toBe(`${OLD}Mine.\n`);
    expect(screen.queryByText(/Showing the index/)).toBeNull();
  });

  it('goes back to the index once the words over a page that is gone are let go of', async () => {
    const { bridge } = await openLibrary({ files: { ...files, 'wiki/other.md': OLD.replace('Old refunds', 'Other') }, address: at });
    press(await screen.findByTestId('library-wiki-edit'));
    await editor();
    type(`${OLD}Mine.\n`);
    await act(async () => {
      await bridge.invoke('remove_vault_entry', { rootPath: bridge.root, relativePath: 'wiki/old-refunds.md', over: { text: OLD } });
    });
    await screen.findByTestId('editor-gone');
    press(screen.getByRole('button', { name: 'Close' }));
    press(await screen.findByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Markdown editor' })).toBeNull());
    expect(await screen.findByText(/Showing the index/)).toBeInTheDocument();
  });

  it('keeps the words of the only page in reach after its file is gone, and asks for a first source once they are let go of', async () => {
    const page = await openLibrary({ files: { 'wiki/old-refunds.md': OLD }, address: at });
    press(await screen.findByTestId('library-wiki-edit'));
    await editor();
    type(`${OLD}Mine.\n`);
    await act(async () => {
      await page.bridge.invoke('remove_vault_entry', { rootPath: page.bridge.root, relativePath: 'wiki/old-refunds.md', over: { text: OLD } });
    });
    await screen.findByTestId('editor-gone');
    await page.away();
    await page.back();
    expect((await editor()).value).toBe(`${OLD}Mine.\n`);
    press(screen.getByRole('button', { name: 'Close' }));
    press(await screen.findByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'empty-folder'));
  });

  it('changes one line of a Windows file, byte order mark and all, and does not call the save work', async () => {
    const windows = `\uFEFF${OLD.replaceAll('\n', '\r\n')}`;
    const bytes = (source: string) => [...new TextEncoder().encode(source)];
    const { bridge } = await openLibrary({ files: { 'sources/one.md': '# One\n' }, binaryFiles: { 'wiki/old-refunds.md': new TextEncoder().encode(windows) }, address: at });
    press(await screen.findByTestId('library-wiki-edit'));
    expect((await editor()).value).toBe(OLD);
    type(OLD.replace('In short.', 'In shorts.'));
    press(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect([...bridge.files.get('wiki/old-refunds.md')!]).toEqual(bytes(windows.replace('In short.', 'In shorts.'))));
    await waitFor(() => expect(screen.getByTestId('docs-save-state')).toHaveTextContent('Saved'));
    expect(screen.queryByTestId('editor-conflict')).toBeNull();
    expect(screen.queryByText(/Wiki page changed/)).toBeNull();
    type(OLD.replace('In short.', 'In shorter.'));
    press(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect([...bridge.files.get('wiki/old-refunds.md')!]).toEqual(bytes(windows.replace('In short.', 'In shorter.'))));
  });
});
