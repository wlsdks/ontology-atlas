import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { holdEditorText, type VaultDoc } from '@/entities/docs-vault';
import { useHeldDocument } from './use-held-document';

const SCOPE = 'folder';
const docOf = (slug: string, uid = 'one') => ({ slug, title: 'Refund', mtime: 5, frontmatter: { uid } }) as unknown as VaultDoc;

beforeEach(() => window.localStorage.clear());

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
