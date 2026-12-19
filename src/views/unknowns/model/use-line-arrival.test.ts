// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useLineArrival } from './use-line-arrival';

type Props = { line: string | undefined; read: boolean; rows: string[] };

function arrive(initialProps: Props) {
  const select = vi.fn();
  const drop = vi.fn();
  const view = renderHook(
    ({ line, read, rows }: Props) => useLineArrival({ line, read, folder: '/vault', holds: (key) => rows.includes(key), select, drop }),
    { initialProps },
  );
  return { ...view, select, drop };
}

describe('useLineArrival', () => {
  it('waits for the rows, then selects the named line and drops it from the address', () => {
    const { rerender, select, drop } = arrive({ line: 'capabilities/import:10', read: false, rows: [] });
    expect(select).not.toHaveBeenCalled();
    expect(drop).not.toHaveBeenCalled();

    rerender({ line: 'capabilities/import:10', read: true, rows: ['capabilities/import:10'] });
    expect(select).toHaveBeenCalledExactlyOnceWith('capabilities/import:10');
    expect(drop).toHaveBeenCalledOnce();
  });

  it('drops a line the folder does not hold, so it never selects once that line appears', () => {
    const { rerender, select, drop } = arrive({ line: 'capabilities/import:10', read: true, rows: ['capabilities/cart:4'] });
    expect(drop).toHaveBeenCalledOnce();

    // The router has dropped the line; a later read that holds it selects nothing.
    rerender({ line: undefined, read: true, rows: ['capabilities/cart:4', 'capabilities/import:10'] });
    expect(select).not.toHaveBeenCalled();
  });
});
