import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { useQuerySlugVerdict } from './use-query-slug-verdict';

const useVerdict = ({ query, folder, isGone = false }: { query: string; folder: string[]; isGone?: boolean }) => useQuerySlugVerdict({
  address: { writeAddress: vi.fn() } as never,
  vault: { normalizedQuerySlug: query, docsBySlug: new Map(folder.map((slug) => [slug, {}])), selectedMovedTo: null, selectedIsGone: isGone } as never,
  src: { recentKey: 'shop', vaultScopeSettled: true } as never,
}).missingQuerySlug;

it('says a document is missing only once its words are off the screen', () => {
  const { result, rerender } = renderHook(useVerdict, { initialProps: { query: 'refund', folder: ['order'], isGone: true } });
  expect(result.current).toBeNull();
  rerender({ query: 'refund', folder: ['order'], isGone: false });
  expect(result.current).toBe('refund');
});

it('leaves no word of a missing document behind one that was followed to its new name', () => {
  const { result, rerender } = renderHook(useVerdict, { initialProps: { query: 'refund', folder: ['order'], isGone: true } });
  rerender({ query: 'ledger', folder: ['order', 'ledger'], isGone: false });
  expect(result.current).toBeNull();
});
