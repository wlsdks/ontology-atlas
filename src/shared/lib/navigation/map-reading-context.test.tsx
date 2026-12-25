import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useMapReadingContext } from './map-reading-context';

describe('map reading context', () => {
  it('retains what the map showed and the search across route remounts for the same folder', () => {
    const scope = {};
    const first = renderHook(() => useMapReadingContext(scope));
    act(() => {
      first.result.current.leaveAt({ lens: 'workarounds', lensPlace: 'folder:src/legacy' });
      first.result.current.search('settle');
    });
    first.unmount();
    const next = renderHook(() => useMapReadingContext(scope));
    expect(next.result.current.place).toEqual({ lens: 'workarounds', lensPlace: 'folder:src/legacy' });
    expect(next.result.current.query).toBe('settle');
  });

  it('keeps same-name folders and writes from an older folder separate', () => {
    const firstScope = { name: 'ontology' };
    const secondScope = { name: 'ontology' };
    const old = renderHook(() => useMapReadingContext(firstScope));
    const current = renderHook(() => useMapReadingContext(secondScope));
    act(() => {
      current.result.current.leaveAt({ p: 'domain:payments' });
      old.result.current.leaveAt({ p: 'domain:orders' });
      old.result.current.search('orders');
    });
    expect(current.result.current.place).toEqual({ p: 'domain:payments' });
    expect(current.result.current.query).toBe('');
  });

  it('shares live edits and intentional clearing with navigation consumers', () => {
    const scope = {};
    const map = renderHook(() => useMapReadingContext(scope));
    const navigation = renderHook(() => useMapReadingContext(scope));
    act(() => {
      map.result.current.leaveAt({ p: 'domain:payments' });
      map.result.current.search('payments');
    });
    expect(navigation.result.current.place).toEqual({ p: 'domain:payments' });
    act(() => {
      map.result.current.leaveAt({});
      map.result.current.search('');
    });
    expect(navigation.result.current.place).toEqual({});
    expect(navigation.result.current.query).toBe('');
  });

  it('does not recover another unscoped view', () => {
    const first = renderHook(() => useMapReadingContext(null));
    act(() => first.result.current.search('private search'));
    first.unmount();
    const next = renderHook(() => useMapReadingContext(null));
    expect(next.result.current.query).toBe('');
  });
});
