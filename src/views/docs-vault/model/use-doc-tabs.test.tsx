import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import type { VaultDoc } from '@/entities/docs-vault';
import { storeDocTabs } from '../lib/doc-tabs/doc-tabs';
import { useDocTabs } from './use-doc-tabs';

type Args = Parameters<typeof useDocTabs>[0];

let locale = 'ko';
const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale={locale} messages={{}}>{children}</IntlProvider>;
const pay = { slug: 'capabilities/pay', title: 'Pay', frontmatter: { title: 'Pay', display_ko: '결제' } } as unknown as VaultDoc;

beforeEach(() => window.localStorage.clear());

it('names an open tab in the language read now, before its document is opened again', () => {
  storeDocTabs('shop', [{ slug: pay.slug, title: '결제', lastActivatedAt: 1 }]);
  const slugs = new Set([pay.slug]);
  const args = {
    address: { writeAddress: vi.fn() },
    vault: { vaultSlugs: slugs, scopedDocSlugs: slugs, listsSettled: true, normalizedQuerySlug: null, selectedSlug: null, docsBySlug: new Map([[pay.slug, pay]]) },
    src: { recentKey: 'shop', stored: true },
  } as unknown as Args;
  const { result, rerender } = renderHook(() => useDocTabs(args), { wrapper });
  expect(result.current.openDocTabs[0].title).toBe('결제');
  locale = 'en';
  act(() => rerender());
  expect(result.current.openDocTabs[0].title).toBe('Pay');
});

it('names the open document among the tabs once its file is gone, and closing that tab leads to another', () => {
  storeDocTabs('shop', [{ slug: pay.slug, title: 'Pay', lastActivatedAt: 1 }]);
  const slugs = new Set([pay.slug]);
  const gone = { slug: 'domains/desk', title: 'Desk', frontmatter: {} } as unknown as VaultDoc;
  const args = {
    address: { writeAddress: vi.fn() },
    vault: { vaultSlugs: slugs, scopedDocSlugs: slugs, listsSettled: true, normalizedQuerySlug: gone.slug, selectedSlug: gone.slug, selectedDoc: gone, selectedIsGone: true, docsBySlug: new Map([[pay.slug, pay]]) },
    src: { recentKey: 'shop', stored: true },
  } as unknown as Args;
  const { result } = renderHook(() => useDocTabs(args), { wrapper });
  expect(result.current.openDocTabs.map((tab) => tab.title)).toEqual(['Pay', 'Desk']);
  let next: string | null = null;
  act(() => void (next = result.current.closeDocTabInWorkingSet(gone.slug, gone.slug)));
  expect(next).toBe(pay.slug);
});
