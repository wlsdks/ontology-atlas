import { useLayoutEffect, useState, type RefObject } from 'react';

/** The floor widths, in rem, at which the rooms stand in two and in three columns. */
const TWO_COLUMNS_REM = 52;
const THREE_COLUMNS_REM = 84;

function columnsFor(width: number): number {
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  if (width >= THREE_COLUMNS_REM * rem) return 3;
  if (width >= TWO_COLUMNS_REM * rem) return 2;
  return 1;
}

/**
 * How many columns of rooms the floor holds at its present width. Measured before paint and again
 * on every resize, because the rooms are dealt into columns by weight rather than flowed by CSS.
 */
export function useFloorColumns(floorRef: RefObject<HTMLElement | null>): number {
  const [columns, setColumns] = useState(1);
  useLayoutEffect(() => {
    const floor = floorRef.current;
    if (!floor) return;
    const measure = () => setColumns(columnsFor(floor.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(floor);
    return () => observer.disconnect();
  }, [floorRef]);
  return columns;
}
