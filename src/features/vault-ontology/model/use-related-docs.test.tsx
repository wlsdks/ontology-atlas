import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';

import { useRelatedDocs } from './use-related-docs';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const FILES = {
  'a.md': '---\nprojects: [store]\n---\n\n# First\n',
  'b.md': '---\ntags: [second]\n---\n\n# Second\n',
  'c.md': '# Online Store plan\n',
  'd.md': '# Elsewhere\n',
};

/** What each commit drew, so a row that flashed away for one render is seen. */
let drawn: string[] = [];

function Rows({ slug, limit = 5 }: { slug: string; limit?: number }) {
  const rows = useRelatedDocs({ slug, name: 'Online Store', aliases: ['second'] }, limit);
  const text = rows.map(({ doc, reasons }) => `${doc.title}:${reasons.join('+')}`).join(' ');
  if (drawn.at(-1) !== text) drawn.push(text);
  return <p data-testid="rows">{text}</p>;
}

const page = (folder: HeldVaultThroughRust, slug = 'store', limit?: number) => (
  <FixedLocalVault vault={folder.vault()}><Rows slug={slug} limit={limit} /></FixedLocalVault>
);
const rows = () => screen.getByTestId('rows').textContent;

describe('the notes about a project', () => {
  beforeEach(() => {
    drawn = [];
    api.invoke.mockReset();
  });

  async function open() {
    const folder = await heldVaultThroughRust(FILES);
    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
    return folder;
  }

  it('lists what Rust picked, the surest first, with the reasons a row shows', async () => {
    const folder = await open();
    render(page(folder));
    await waitFor(() => expect(rows()).toBe('First:frontmatter.projects Online Store plan:title Second:tag'));
  });

  it('keeps the rows shown through a save until the next revision is answered', async () => {
    const folder = await open();
    const { rerender } = render(page(folder, 'store', 1));
    await waitFor(() => expect(rows()).toBe('First:frontmatter.projects'));
    await act(() => folder.save({ 'd.md': '---\nprojects: [store]\ntags: [store]\n---\n\n# Now about it\n' }));
    rerender(page(folder, 'store', 1));
    await waitFor(() => expect(rows()).toBe('Now about it:frontmatter.projects+tag'));
    expect(drawn).toEqual(['', 'First:frontmatter.projects', 'Now about it:frontmatter.projects+tag']);
  });

  it('never shows the last project’s notes as another project’s', async () => {
    const folder = await open();
    const { rerender } = render(page(folder));
    await waitFor(() => expect(rows()).toContain('First'));
    rerender(page(folder, 'other'));
    expect(rows()).toBe('');
    await waitFor(() => expect(rows()).toBe('Online Store plan:title Second:tag'));
  });

  it('asks nothing while the folder is still being read', () => {
    const arriving = { status: 'opening', isReloadingSameVault: false, manifest: { docs: [], tags: {}, tree: { name: '', path: '', type: 'dir' } } };
    render(<FixedLocalVault vault={arriving as never}><Rows slug="store" /></FixedLocalVault>);
    expect(rows()).toBe('');
    expect(api.invoke).not.toHaveBeenCalled();
  });
});
