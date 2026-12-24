import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';

import { useTopologyCanvasFocus } from './use-topology-canvas-focus';

it('keeps the far end of the relation being read pointed at when the concept panel, closing late, lets go of its rows', () => {
  const { result } = renderHook(() => useTopologyCanvasFocus({ topologyVaultReadModel: { ontologyInsight: null, selectedOntologyNode: null, fullDetailSlug: null, setFullDetailSlug: () => {} } }));
  const { panelHoverNodeIdRef: pointed, holdMapPointedAt, handleDatasheetHoverConnection } = result.current;
  act(() => holdMapPointedAt('capability:refund'));
  act(() => handleDatasheetHoverConnection(null));
  expect(pointed.current).toBe('capability:refund');
  act(() => handleDatasheetHoverConnection('capability:order'));
  expect(pointed.current).toBe('capability:order');
  act(() => handleDatasheetHoverConnection(null));
  expect(pointed.current).toBe('capability:refund');
  act(() => holdMapPointedAt(null));
  expect(pointed.current).toBeNull();
});
