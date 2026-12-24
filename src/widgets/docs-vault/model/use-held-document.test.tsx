import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { holdEditorText, readEditorDraft, writeEditorDraft, type VaultDoc } from '@/entities/docs-vault';
import { registerEditorFlush } from '../lib/editor/editor-place';
import { useFollowMovedDocument } from './use-follow-moved-document';
import { useHeldDocument } from './use-held-document';

const SCOPE = 'folder';
const docOf = (slug: string, uid = 'one') => ({ slug, title: 'Refund', mtime: 5, frontmatter: { uid } }) as unknown as VaultDoc;
const draftOf = (slug: string, content: string, updatedAt: number) => ({ slug, content, diskContent: 'in the file', diskMtime: 5, updatedAt });

beforeEach(() => window.localStorage.clear());

function openDocument() {
  const at = (address: string, documents: VaultDoc[]) => ({ address, documents });
  const { result, rerender } = renderHook(
    ({ address, documents }: ReturnType<typeof at>) => useHeldDocument({ vaultScope: SCOPE, address, documents, isRead: true, found: documents.find((doc) => doc.slug === address) ?? null }),
    { initialProps: at('refund', [docOf('refund')]) },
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
});

describe('following it', () => {
  const props = (shown: string, movedTo: string | null) => ({ shown, movedTo });

  it('takes along the words typed so far, and those typed while the address changed', () => {
    const follow = vi.fn(() => true);
    let typed = 'first words';
    const forget = registerEditorFlush(SCOPE, 'refund', () => writeEditorDraft(SCOPE, draftOf('refund', typed, 1)));
    const { rerender } = renderHook(({ shown, movedTo }) => useFollowMovedDocument({ vaultScope: SCOPE, shown, movedTo, follow }), { initialProps: props('refund', null) });
    rerender(props('refund', 'ledger'));
    expect(follow).toHaveBeenCalledWith('refund', 'ledger');
    expect(readEditorDraft(SCOPE, 'ledger')?.content).toBe('first words');
    typed = 'first words and more';
    writeEditorDraft(SCOPE, draftOf('refund', typed, 2));
    forget();
    rerender(props('ledger', null));
    expect(readEditorDraft(SCOPE, 'ledger')).toMatchObject({ slug: 'ledger', content: typed, diskContent: 'in the file' });
    expect(readEditorDraft(SCOPE, 'refund')).toBeNull();
  });

  it('leaves the draft to the app when the app moves the file itself', () => {
    writeEditorDraft(SCOPE, draftOf('refund', 'words', 1));
    renderHook(() => useFollowMovedDocument({ vaultScope: SCOPE, shown: 'refund', movedTo: 'ledger', follow: () => false }));
    expect(readEditorDraft(SCOPE, 'refund')?.content).toBe('words');
    expect(readEditorDraft(SCOPE, 'ledger')).toBeNull();
  });
});
