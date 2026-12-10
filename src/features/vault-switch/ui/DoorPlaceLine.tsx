import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import type { RecentVaultPlace } from '../lib/recent-vault-row';
import { fitPlaceHead, graphemeCuts } from '../lib/place-fit';

const ELLIPSIS = '…';

/**
 * A door row's place: the shared part gives way, cut by hand so it ends at its ellipsis and the part
 * that tells namesakes apart follows it directly on every row. A copy of the whole head, unseen and
 * clipped by the line, is what the cut measures, so the widths are the line's own (font, numerals).
 * A place with no differing part is one cut-at-the-end line. On the active row's raised fill the ink
 * steps up one, to stay above 7:1.
 */
export function DoorPlaceLine({ place, active }: { place: RecentVaultPlace | null; active: boolean }) {
  const lineRef = useRef<HTMLSpanElement>(null);
  const tailRef = useRef<HTMLSpanElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [kept, setKept] = useState<number | null>(null);
  const shared = place?.shared ?? '';
  const differing = place?.differing ?? '';

  useLayoutEffect(() => {
    const line = lineRef.current;
    const tail = tailRef.current;
    const measure = measureRef.current;
    const text = measure?.firstChild;
    if (!differing || !line || !tail || !measure || !(text instanceof Text)) return;
    const range = document.createRange();
    // Without layout (a test's document) there is nothing to measure; the line clips the whole head.
    if (typeof range.getBoundingClientRect !== 'function' || typeof ResizeObserver === 'undefined') return;
    const widthOf = (count: number) => {
      range.setStart(text, 0);
      range.setEnd(text, count);
      return range.getBoundingClientRect().width;
    };
    const ellipsisWidth = () => {
      range.setStart(text, shared.length);
      range.setEnd(text, shared.length + ELLIPSIS.length);
      return range.getBoundingClientRect().width;
    };
    // A cut stands only where a character as read ends, so an emoji or a jamo syllable stays whole.
    const cuts = graphemeCuts(shared);
    const fit = () => {
      const room = line.getBoundingClientRect().width - tail.getBoundingClientRect().width;
      setKept(fitPlaceHead(widthOf, cuts, ellipsisWidth(), room));
    };
    fit();
    // The line's width, and the glyphs' own: a font that loads after the first fit, or a numeral
    // style, resizes the unseen head and the tail while the line stands still.
    const observer = new ResizeObserver(fit);
    observer.observe(line);
    observer.observe(tail);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [shared, differing]);

  return (
    <span
      ref={lineRef}
      data-testid="recent-vault-place"
      className={cn(
        'relative flex min-w-0 overflow-hidden whitespace-pre text-label tabular-nums',
        active ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]',
      )}
    >
      {place && differing ? (
        <>
          <span data-testid="recent-vault-place-shared" className="shrink-0">
            {kept === null ? shared : `${shared.slice(0, kept)}${ELLIPSIS}`}
          </span>
          <span ref={tailRef} data-testid="recent-vault-place-differing" className="shrink-0">
            {differing}
          </span>
          <span ref={measureRef} aria-hidden className="invisible absolute top-0 left-0">
            {`${shared}${ELLIPSIS}`}
          </span>
        </>
      ) : place ? (
        <span data-testid="recent-vault-place-shared" className="min-w-0 truncate">
          {shared}
        </span>
      ) : null}
    </span>
  );
}
