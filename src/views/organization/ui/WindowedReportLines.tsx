import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

import { useWindowedRows } from '@/shared/lib/list-rows/use-windowed-rows';

/** Lines each side of the view drawn ahead of a scroll. */
const OVERSCAN_LINES = 4;
const INITIAL_LINES = 12;

const lineButtons = (line: Element) => [...line.querySelectorAll<HTMLElement>('button')];

/**
 * One section's lines, only those near the view in the page: a report of thousands of lines stays a
 * few dozen. Each line carries `data-row-index`. Tab and Shift+Tab keep the reading order: from the
 * last line drawn they bring the next line in and focus it, where the browser would skip to the
 * next line it finds drawn. `returnTo` names a line to bring back into view; once it is drawn,
 * `onReached` receives it.
 */
export function WindowedReportLines({
  count,
  estimate,
  list,
  className,
  renderLine,
  returnTo,
  onReached,
}: {
  count: number;
  /** A line's height before it is measured. */
  estimate: number;
  list: 'div' | 'ul';
  className: string;
  renderLine: (index: number) => ReactNode;
  returnTo: number | null;
  onReached: (line: HTMLElement) => void;
}) {
  const [range, listRef, scrollToRow] = useWindowedRows<HTMLElement>({ count, estimate, overscan: OVERSCAN_LINES, initialRows: INITIAL_LINES });
  /** A line Tab moved to before it was drawn, and whether focus enters it at its first button. */
  const tabbingRef = useRef<{ index: number; forward: boolean } | null>(null);

  useLayoutEffect(() => {
    const tabbing = tabbingRef.current;
    const line = tabbing ? listRef.current?.querySelector(`[data-row-index="${tabbing.index}"]`) : null;
    if (!tabbing || !line) return;
    tabbingRef.current = null;
    const buttons = lineButtons(line);
    (tabbing.forward ? buttons[0] : buttons.at(-1))?.focus();
  });

  // After the window's own first measure, so the jump lands on measured and estimated heights.
  useEffect(() => {
    if (returnTo === null) return;
    const line = listRef.current?.querySelector<HTMLElement>(`[data-row-index="${returnTo}"]`);
    if (line) onReached(line);
    else scrollToRow(returnTo);
  });

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement;
    const line = target.closest<HTMLElement>('[data-row-index]');
    if (!line) return;
    const forward = !event.shiftKey;
    const buttons = lineButtons(line);
    if (target !== (forward ? buttons.at(-1) : buttons[0])) return;
    const next = Number(line.dataset.rowIndex) + (forward ? 1 : -1);
    if (next < 0 || next >= count || (next >= range.start && next < range.end)) return;
    event.preventDefault();
    tabbingRef.current = { index: next, forward };
    scrollToRow(next);
  };

  const lines = [];
  for (let index = range.start; index < range.end; index += 1) lines.push(renderLine(index));
  const props = {
    'data-window': `${range.start}-${range.end}`,
    style: { paddingTop: range.before, paddingBottom: range.after },
    className,
    onKeyDown,
  };
  return list === 'ul' ? (
    <ul ref={listRef as RefObject<HTMLUListElement | null>} {...props}>{lines}</ul>
  ) : (
    <div ref={listRef as RefObject<HTMLDivElement | null>} {...props}>{lines}</div>
  );
}
