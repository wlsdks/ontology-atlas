import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it } from 'vitest';
import { draftStorageKey } from '@/entities/docs-vault';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { useDocAccess } from './use-doc-access';

const wrapper = ({ children }: { children: ReactNode }) => <FixedLocalVault vault={{ manifest: null, fileHandles: new Map(), imageHandles: new Map() }}>{children}</FixedLocalVault>;

afterEach(() => window.localStorage.clear());

it('opens a document made by hand in the editor, and every other one to read', () => {
  const { result, rerender } = renderHook((props: { selectedSlug: string | null }) => useDocAccess({ isLocalSourceLoaded: true, selectedIsGone: false, vaultScope: 'local:shop', ...props }), { wrapper, initialProps: { selectedSlug: null as string | null } });
  act(() => result.current.setWriteOnOpen('documents/first'));
  rerender({ selectedSlug: 'documents/first' });
  expect(result.current.editing).toBe(true);
  rerender({ selectedSlug: 'documents/second' });
  expect(result.current.editing).toBe(false);
  rerender({ selectedSlug: 'documents/first' });
  expect(result.current.editing).toBe(false);
});

it('opens a document that is gone in its editor, and leaves the person writing when its file comes back', () => {
  const { result, rerender } = renderHook((props: { selectedSlug: string; selectedIsGone: boolean }) => useDocAccess({ isLocalSourceLoaded: true, vaultScope: 'local:shop', ...props }), { wrapper, initialProps: { selectedSlug: 'refund', selectedIsGone: false } });
  expect(result.current.editing).toBe(false);
  rerender({ selectedSlug: 'refund', selectedIsGone: true });
  expect(result.current.editing).toBe(true);
  rerender({ selectedSlug: 'refund', selectedIsGone: false });
  expect(result.current.editing).toBe(true);
  rerender({ selectedSlug: 'orders', selectedIsGone: true });
  expect(result.current.editing).toBe(true);
});

it('comes back to the editor a document with unsaved words was left in, and to reading once Preview was chosen', () => {
  const visit = () => renderHook((props: { selectedSlug: string | null }) => useDocAccess({ isLocalSourceLoaded: true, selectedIsGone: false, vaultScope: 'local:shop', ...props }), { wrapper, initialProps: { selectedSlug: 'capabilities/pay' as string | null } });
  const first = visit();
  expect(first.result.current.editing).toBe(false);
  act(() => first.result.current.setEditing(true));
  window.localStorage.setItem(draftStorageKey('local:shop', 'capabilities/pay'), JSON.stringify({ slug: 'capabilities/pay', content: 'mine', diskContent: 'file', updatedAt: 1 }));
  first.rerender({ selectedSlug: 'capabilities/other' });
  expect(first.result.current.editing).toBe(false);
  first.unmount();
  const second = visit();
  expect(second.result.current.editing).toBe(true);
  act(() => second.result.current.setEditing(false));
  second.unmount();
  expect(visit().result.current.editing).toBe(false);
});
