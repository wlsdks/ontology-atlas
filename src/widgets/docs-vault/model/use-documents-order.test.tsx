import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import koMessages from '../../../../messages/ko.json';
import { useOpenFolderManifest } from '@/entities/vault-session';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { DocsVaultTree } from '../ui/DocsVaultTree';
import type { DocsTreeGroup, DocsTreeSort } from './use-documents-order';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

/** Each file is newer than the one before it. */
const FILES = {
  'archive/old.md': '# Old\n',
  'alpha.md': '---\ndisplay_ko: 환불\n---\n\n# Alpha\n',
  'beta.md': '---\ndisplay_ko: 가입\n---\n\n# Beta\n',
  'launch/plan.md': '# Plan\n',
};

const rows = () => screen.queryAllByRole('button').map((row) => row.textContent!.replace(/\d+$/, '')).join(' ');

interface Asked {
  sort?: DocsTreeSort;
  group?: DocsTreeGroup;
  selected?: string | null;
}

function Tree({ sort, group, selected = null }: Asked) {
  const manifest = useOpenFolderManifest()!;
  const docsBySlug = new Map(manifest.docs.map((doc) => [doc.slug, doc]));
  return <DocsVaultTree tree={manifest.tree} docsBySlug={docsBySlug} selectedSlug={selected} onSelect={() => {}} sort={sort} group={group} />;
}

const page = (folder: HeldVaultThroughRust, asked: Asked = {}) => (
  <IntlProvider locale="ko" messages={koMessages}>
    <FixedLocalVault vault={folder.vault()}><Tree {...asked} /></FixedLocalVault>
  </IntlProvider>
);

describe('the documents tree in the order Rust puts it', () => {
  beforeEach(() => {
    api.invoke.mockReset();
  });

  async function open() {
    const folder = await heldVaultThroughRust(FILES);
    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
    return folder;
  }

  it('draws the rows once, by the names they show', async () => {
    render(page(await open()));
    expect(rows()).toBe('');
    await waitFor(() => expect(rows()).toBe('archive launch 가입 환불'));
  });

  it('keeps one order drawn until the other is answered', async () => {
    const folder = await open();
    const { rerender } = render(page(folder));
    await waitFor(() => expect(rows()).toContain('가입'));
    rerender(page(folder, { sort: 'recent', group: 'docs' }));
    expect(rows()).toBe('archive launch 가입 환불');
    await waitFor(() => expect(rows()).toBe('가입 환불 launch archive'));
    rerender(page(folder));
    expect(rows(), 'an order already answered at this revision is drawn at once').toBe('archive launch 가입 환불');
  });

  it('says a kind once on its folder, and lets the closed folder stand in for the open document', async () => {
    const folder = await heldVaultThroughRust({
      'capabilities/pay.md': '---\nkind: capability\ntitle: Pay\n---\n\n# Pay\n',
      'capabilities/refund.md': '---\nkind: capability\ntitle: Refund\n---\n\n# Refund\n',
      'capabilities/stray.md': '---\nkind: element\ntitle: Stray\n---\n\n# Stray\n',
    });
    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
    render(page(folder, { selected: 'capabilities/refund' }));
    const row = (name: RegExp) => screen.getByRole('button', { name });
    const kindIn = (button: HTMLElement) => button.querySelector('[data-kind-glyph]')?.getAttribute('data-kind-glyph') ?? null;
    await waitFor(() => expect(row(/Refund/)).toHaveAttribute('aria-current', 'page'));
    expect(kindIn(row(/capabilities/))).toBe('capability');
    expect(kindIn(row(/Pay/)), 'the folder has said it').toBeNull();
    expect(kindIn(row(/Refund/)), 'the open row says it itself').toBe('capability');
    expect(kindIn(row(/Stray/)), 'a row that differs from its folder').toBe('element');
    expect(row(/capabilities/)).not.toHaveAttribute('aria-current');

    fireEvent.click(row(/capabilities/));
    expect(row(/capabilities/)).toHaveAttribute('aria-current', 'true');
  });

  it('opens the folder of a document opened from elsewhere, scrolls to its row, and lets the person close the folder', async () => {
    const folder = await open();
    const rowAt = (top: number) => ({ top, bottom: top + 20 }) as DOMRect;
    const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'NAV' ? ({ top: 0, bottom: 100 } as DOMRect) : rowAt(this.textContent === 'Old' ? 400 : 10);
    });
    try {
      const { rerender } = render(page(folder, { selected: 'alpha' }));
      await waitFor(() => expect(rows()).toBe('archive launch 가입 환불'));
      const list = screen.getByTestId('docs-vault-tree');
      expect(list.scrollTop, 'a row in sight moves nothing').toBe(0);
      rerender(page(folder, { selected: 'archive/old' }));
      expect(rows()).toBe('archive Old launch 가입 환불');
      expect(list.scrollTop, 'the row stands in the middle').toBe(360);
      fireEvent.click(screen.getByRole('button', { name: /archive/ }));
      rerender(page(folder, { selected: 'archive/old' }));
      expect(rows()).toBe('archive launch 가입 환불');
    } finally {
      box.mockRestore();
    }
  });

  it('keeps the open folder open and the rows in place through a save', async () => {
    const folder = await open();
    const { rerender } = render(page(folder, { sort: 'recent' }));
    await waitFor(() => expect(rows()).toBe('launch archive 가입 환불'));
    fireEvent.click(screen.getByRole('button', { name: /archive/ }));
    const row = screen.getByRole('button', { name: 'Old' });
    await act(() => folder.save({ 'archive/old.md': '# Old, edited\n' }));
    rerender(page(folder, { sort: 'recent' }));
    expect(rows()).toBe('launch archive Old 가입 환불');
    await waitFor(() => expect(rows()).toBe('archive Old, edited launch 가입 환불'));
    expect(screen.getByRole('button', { name: 'Old, edited' }), 'the row itself moved').toBe(row);
  });

  it('draws the folder in its own order when Rust cannot answer', async () => {
    const folder = await open();
    api.invoke.mockRejectedValue(new Error('no answer'));
    render(page(folder));
    await waitFor(() => expect(screen.getAllByRole('button')).toHaveLength(4));
  });
});
