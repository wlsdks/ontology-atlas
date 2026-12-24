import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { clearEditorDraft, holdEditorText, writeEditorDraft, type VaultDoc } from '@/entities/docs-vault';
import { useHeldDocument } from './use-held-document';

const SCOPE = 'folder';
const docOf = (slug: string, uid = 'one') => ({ slug, title: 'Refund', mtime: 5, frontmatter: { uid } }) as unknown as VaultDoc;

beforeEach(() => window.localStorage.clear());

const leaveWords = (slug: string, title?: string) => writeEditorDraft(SCOPE, { slug, title, content: 'mine', diskContent: 'file', updatedAt: 1 });
type Screen = Pick<Parameters<typeof useHeldDocument>[0], 'address' | 'documents' | 'takenBy'> & { isRead?: boolean };
const openAt = (first: Screen) => renderHook(
  ({ address, documents, isRead = true, takenBy }: Screen) => useHeldDocument({ vaultScope: SCOPE, address, documents, isRead, takenBy, found: documents.find((doc) => doc.slug === address) ?? null }),
  { initialProps: first },
);

function openDocument(...beside: VaultDoc[]) {
  const at = (address: string, documents: VaultDoc[]) => ({ address, documents });
  const { result, rerender } = renderHook(
    ({ address, documents }: ReturnType<typeof at>) => useHeldDocument({ vaultScope: SCOPE, address, documents, isRead: true, found: documents.find((doc) => doc.slug === address) ?? null }),
    { initialProps: at('refund', [docOf('refund'), ...beside]) },
  );
  return { result, folderHolds: (address: string, ...documents: VaultDoc[]) => rerender(at(address, documents)) };
}

describe('a document whose file leaves its name', () => {
  it('stays on screen, and says where it stands, until the address follows', () => {
    const { result, folderHolds } = openDocument();
    folderHolds('refund', docOf('ledger'));
    expect(result.current).toMatchObject({ doc: { slug: 'refund' }, isGone: false, movedTo: 'ledger' });
    folderHolds('ledger', docOf('ledger'));
    expect(result.current).toMatchObject({ doc: { slug: 'ledger' }, isGone: false, movedTo: null });
  });

  it('is gone only when no other file is that document, and then stays for its words alone', () => {
    const { result, folderHolds } = openDocument();
    const letGo = holdEditorText(SCOPE, 'refund');
    folderHolds('refund', docOf('other', 'two'));
    expect(result.current).toMatchObject({ doc: { slug: 'refund' }, isGone: true, movedTo: null });
    act(() => letGo());
    expect(result.current).toMatchObject({ doc: null, isGone: false });
  });

  it('is not looked for in a copy made while it was open', () => {
    const { result, folderHolds } = openDocument();
    holdEditorText(SCOPE, 'refund');
    folderHolds('refund', docOf('refund'), docOf('copy'));
    folderHolds('refund', docOf('copy'));
    expect(result.current).toMatchObject({ doc: { slug: 'refund' }, isGone: true, movedTo: null });
  });

  it('is not looked for in a copy that stood beside it, so its words never go into another file', () => {
    const { result, folderHolds } = openDocument(docOf('copy'));
    holdEditorText(SCOPE, 'refund');
    folderHolds('refund', docOf('copy'));
    expect(result.current).toMatchObject({ doc: { slug: 'refund' }, isGone: true, movedTo: null });
  });
});

describe('a document whose file is gone and whose unsaved words wait', () => {
  it('is opened by its address on a screen that never showed it, until its words are let go of', () => {
    leaveWords('ledger', 'Refund rules');
    const { result } = openAt({ address: 'ledger', documents: [docOf('other', 'two')] });
    expect(result.current).toMatchObject({ doc: { slug: 'ledger', title: 'Refund rules' }, isGone: true, movedTo: null });
    act(() => clearEditorDraft(SCOPE, 'ledger'));
    expect(result.current).toMatchObject({ doc: null, isGone: false });
  });

  it('is not called gone while the folder is still being read, nor over a file that is there', () => {
    leaveWords('ledger');
    const { result, rerender } = openAt({ address: 'ledger', documents: [], isRead: false });
    expect(result.current).toMatchObject({ doc: null, isGone: false });
    rerender({ address: 'ledger', documents: [docOf('ledger')], isRead: true });
    expect(result.current).toMatchObject({ doc: { slug: 'ledger' }, isGone: false });
  });

  it('stays open to be saved again until the folder lists the file it is saved in', () => {
    leaveWords('ledger');
    const { result, rerender } = openAt({ address: 'ledger', documents: [] });
    const letGo = holdEditorText(SCOPE, 'ledger');
    act(() => clearEditorDraft(SCOPE, 'ledger'));
    expect(result.current).toMatchObject({ doc: { slug: 'ledger' }, isGone: true });
    rerender({ address: 'ledger', documents: [docOf('ledger')] });
    act(() => letGo());
    expect(result.current).toMatchObject({ doc: { slug: 'ledger' }, isGone: false });
  });

  it('goes with a file the person deletes here, and stands still while they move it', () => {
    leaveWords('ledger');
    const { result, rerender } = openAt({ address: 'ledger', documents: [docOf('ledger')], takenBy: 'move' });
    rerender({ address: 'ledger', documents: [docOf('moved', 'two')], takenBy: 'move' });
    expect(result.current).toMatchObject({ doc: { slug: 'ledger' }, isGone: false });
    rerender({ address: 'ledger', documents: [docOf('moved', 'two')], takenBy: 'delete' });
    expect(result.current).toMatchObject({ doc: null, isGone: false });
  });
});
