import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it } from 'vitest';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { useDocAccess } from './use-doc-access';

const wrapper = ({ children }: { children: ReactNode }) => <FixedLocalVault vault={{ manifest: null, fileHandles: new Map(), imageHandles: new Map() }}>{children}</FixedLocalVault>;

it('opens a document made by hand in the editor, and every other one to read', () => {
  const { result, rerender } = renderHook((props: { selectedSlug: string | null }) => useDocAccess({ isLocalSourceLoaded: true, ...props }), { wrapper, initialProps: { selectedSlug: null as string | null } });
  act(() => result.current.setWriteOnOpen('documents/first'));
  rerender({ selectedSlug: 'documents/first' });
  expect(result.current.editing).toBe(true);
  rerender({ selectedSlug: 'documents/second' });
  expect(result.current.editing).toBe(false);
  rerender({ selectedSlug: 'documents/first' });
  expect(result.current.editing).toBe(false);
});
