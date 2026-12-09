import { cn } from '@/shared/lib/cn';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** One row of the recent list's slot, the height a recent folder's row takes in it. */
const SLOT_ROW_PX = 52;
/** Before the slot is measured, and in a static render. */
const SLOT_ROWS_BEFORE_MEASURE = 3;
/** Past this many the empty rows read as a loading table, not as a list to come. */
const SLOT_ROWS_MAX = 6;
/** The two bars of an empty row, as shares of its width, so the rows do not repeat in step. */
const BAR_WIDTHS: readonly (readonly [number, number])[] = [
  [38, 62],
  [30, 54],
  [44, 70],
  [34, 58],
];

/** How many rows fit in `heightPx` under a head of `headPx`: at least one, so the note always shows, and at most `SLOT_ROWS_MAX`. O(1). */
function slotRowCount(heightPx: number, headPx: number): number {
  return Math.min(SLOT_ROWS_MAX, Math.max(1, Math.floor((heightPx - headPx) / SLOT_ROW_PX)));
}

/**
 * The open box on a first run: `head` (Browse), then the recent list's slot drawn empty, as many
 * rows as the pane has room for, the first saying what will gather there. The box keeps the place
 * and height the recent folders take once there are some, so the pane holds no dead band.
 */
export function RecentSlotPlaceholder({ head, note }: { head: ReactNode; note: string }) {
  const slotRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(SLOT_ROWS_BEFORE_MEASURE);
  useEffect(() => {
    const slot = slotRef.current;
    if (!slot || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => setRows(slotRowCount(slot.clientHeight, headRef.current?.offsetHeight ?? SLOT_ROW_PX));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={slotRef} data-testid="door-recent-slot" data-slot-rows={rows} className="relative min-h-[calc(2*52px)] flex-1">
      <div className="absolute inset-x-0 top-0 flex flex-col overflow-hidden rounded-card border border-[color:var(--color-border-soft)]">
        <div ref={headRef}>{head}</div>
        {Array.from({ length: rows }, (_, index) => {
          const [first, second] = BAR_WIDTHS[(index - 1 + BAR_WIDTHS.length) % BAR_WIDTHS.length];
          return (
            <div
              key={index}
              aria-hidden={index > 0 || undefined}
              className={cn('flex h-13 shrink-0 items-center gap-3 px-3.5', index === 0 && 'border-t border-[color:var(--color-border-soft)]')}
            >
              {index === 0 ? (
                <>
                  <span className="size-4 shrink-0 rounded-micro border-[1.5px] border-dashed border-[color:var(--color-text-quaternary)]" />
                  <p className="min-w-0 break-keep text-label text-[color:var(--color-text-quaternary)]">{note}</p>
                </>
              ) : (
                <span className="ml-7 grid min-w-0 flex-1 gap-1.5" style={{ opacity: Math.max(0.35, 1 - index * 0.12) }}>
                  <span className="h-2 rounded-full bg-[color:var(--color-overlay-2)]" style={{ width: `${first}%` }} />
                  <span className="h-2 rounded-full bg-[color:var(--color-overlay-1)]" style={{ width: `${second}%` }} />
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
