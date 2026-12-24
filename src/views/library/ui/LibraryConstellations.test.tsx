import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../messages/ko.json';
import type { VaultDoc } from '@/entities/docs-vault';
import { emptyLibraryCollections, serializeLibraryCollections, type LibraryCollections, type LibraryCollectionsSnapshot } from '@/entities/library-collection';
import { ToastProvider } from '@/shared/ui';
import { waitFor } from '@/tests/helpers/wait-for';
import { LibraryConstellations } from './LibraryConstellations';

const mocks = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn(), navigate: vi.fn() }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({ ...await importOriginal<object>(), useNavigate: () => mocks.navigate }));
vi.mock('@/entities/library-collection', async (importOriginal) => ({
  ...await importOriginal<object>(), loadLibraryCollections: mocks.load, saveLibraryCollections: mocks.save,
}));
vi.mock('@/features/vault-ontology', async (importOriginal) => ({
  ...await importOriginal<object>(), useOntologyInsight: () => ({ insight: INSIGHT, error: null }),
}));

const COUPON = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const concept = (kind: string, name: string, uid: string) => ({
  node: { id: `${kind}:${name}`, title: name, kind, projectIds: [], evidenceIds: [`${kind}/${name}`], hasOwnDocument: true },
  document: { slug: `${kind}/${name}`, path: `${kind}/${name}.md`, title: name, frontmatter: { kind, uid } } as unknown as VaultDoc,
});
const CONCEPTS = [concept('domain', '주문', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), concept('capability', '쿠폰', COUPON)];
const { INSIGHT } = vi.hoisted(() => ({ INSIGHT: { nodes: [] as unknown[], edges: [] } }));
INSIGHT.nodes.push(...CONCEPTS.map(({ node }) => node));

const words = koMessages.library.collections;
const setWords = koMessages.constellations;
const VAULT = { kind: 'directory', name: 'vault' } as FileSystemDirectoryHandle;
const SET = '11111111-1111-4111-8111-111111111111';
const instant = '2026-09-15T00:00:00.000Z';
let disk: LibraryCollections;

const page = () => render(
  <IntlProvider locale="ko" messages={koMessages}>
    <ToastProvider><LibraryConstellations handle={VAULT} documents={CONCEPTS.map(({ document }) => document)} /></ToastProvider>
  </IntlProvider>,
);

beforeEach(() => {
  mocks.navigate.mockReset();
  disk = emptyLibraryCollections();
  mocks.load.mockImplementation(async () => ({ parsed: { status: 'ready', value: disk }, expectedContent: serializeLibraryCollections(disk) }));
  mocks.save.mockImplementation(async (_handle: unknown, _read: LibraryCollectionsSnapshot, value: LibraryCollections) => {
    disk = value;
    return { parsed: { status: 'ready', value }, expectedContent: serializeLibraryCollections(value) };
  });
});

describe('the Concept sets page', () => {
  it('says a newer Atlas saved the file, and offers nothing that would write over it', async () => {
    mocks.load.mockImplementation(async () => ({ parsed: { status: 'newer', raw: '{}', reason: '' }, expectedContent: '{}' }));
    page();
    expect(await screen.findByText(words.newerTitle)).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('starts a set here from the concept pressed, without leaving for the map', async () => {
    page();
    const rows = await screen.findByTestId('library-collections-starting-concepts');
    fireEvent.click(within(rows).getByRole('button', { name: /쿠폰/ }));
    const editor = await screen.findByTestId('saved-constellation-editor');
    expect(within(editor).getByRole('checkbox', { name: /쿠폰/ })).toBeChecked();
    expect(within(editor).getByRole('checkbox', { name: /주문/ })).not.toBeChecked();
    fireEvent.change(within(editor).getByRole('textbox', { name: setWords.nameLabel }), { target: { value: '쿠폰 점검' } });
    fireEvent.click(within(editor).getByRole('button', { name: setWords.save }));
    expect(await screen.findByRole('button', { name: words.editNamed.replace('{name}', '쿠폰 점검') })).toBeVisible();
    expect(disk.items.map(({ target }) => target.kind === 'ontology' && target.uid)).toEqual([COUPON]);
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it('edits a set in place, and deletes it with an Undo that writes the same file back', async () => {
    disk = {
      ...disk,
      folders: [{ id: SET, name: '쿠폰 점검', parentId: null, order: 0, presentation: 'constellation', createdAt: instant, updatedAt: instant }],
      items: [{ id: '22222222-2222-4222-8222-222222222222', folderId: SET, order: 0, label: '쿠폰', target: { kind: 'ontology', uid: COUPON, lastKnownPath: 'capability/쿠폰.md' } }],
    };
    const before = serializeLibraryCollections(disk);
    page();
    fireEvent.click(await screen.findByTestId(`library-constellation-edit-${SET}`));
    expect(await screen.findByRole('textbox', { name: setWords.nameLabel })).toHaveValue('쿠폰 점검');
    fireEvent.click(screen.getByRole('button', { name: setWords.cancel }));

    fireEvent.click(screen.getByTestId(`library-constellation-delete-${SET}`));
    await waitFor(() => expect(disk.folders).toEqual([]));
    fireEvent.click(await screen.findByRole('button', { name: setWords.undo }));
    await waitFor(() => expect(serializeLibraryCollections(disk)).toBe(before));
    expect(await screen.findByTestId(`library-constellation-${SET}`)).toBeVisible();
  });

  it('says a delete that did not land, and keeps the row', async () => {
    disk = { ...disk, folders: [{ id: SET, name: '쿠폰 점검', parentId: null, order: 0, presentation: 'constellation', createdAt: instant, updatedAt: instant }] };
    mocks.save.mockRejectedValue(new Error('disk full'));
    page();
    fireEvent.click(await screen.findByTestId(`library-constellation-delete-${SET}`));
    expect(await screen.findByText(setWords.deleteError)).toBeInTheDocument();
    expect(screen.getByTestId(`library-constellation-${SET}`)).toBeInTheDocument();
  });
});
