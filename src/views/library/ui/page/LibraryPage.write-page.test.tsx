import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor } from '@testing-library/react';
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
});
