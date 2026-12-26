import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { fitPath, foldersToKeep, graphemeCuts, type MiddleCut } from '../lib/place-fit';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';

const ELLIPSIS = '…';
const NO_PATHS: readonly string[] = [];

/**
 * A folder's path on one line, cut in its middle when it is too long: its last two folders stand, one
 * more while a path of `among` ends the same. The whole path is its tooltip. An unseen copy gives the line its width and
 * is what the cut measures, so the widths are the line's own font's.
 */
export function FolderPathLine({ path, among = NO_PATHS, className }: { path: string; among?: readonly string[]; className?: string }) {
  const measureRef = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState<MiddleCut | null>(null);
  const text = displayFolderPath(path);
  const keptFolders = foldersToKeep(text, among.map((other) => displayFolderPath(other)));

  useLayoutEffect(() => {
    const measure = measureRef.current;
    const node = measure?.firstChild;
    if (!measure || !(node instanceof Text)) return;
    const range = document.createRange();
    // Without layout (a test's document) there is nothing to measure; the line clips the whole path.
    if (typeof range.getBoundingClientRect !== 'function' || typeof ResizeObserver === 'undefined') return;
    const widthOf = (from: number, to: number) => {
      range.setStart(node, from);
      range.setEnd(node, to);
      return range.getBoundingClientRect().width;
    };
    const cuts = graphemeCuts(text);
    const fit = () =>
      setCut(fitPath(text, keptFolders, widthOf, cuts, widthOf(text.length, text.length + ELLIPSIS.length), measure.getBoundingClientRect().width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [text, keptFolders]);

  return (
    <span title={path} data-testid="folder-path-line" className={cn('grid min-w-0 whitespace-pre', className)}>
      <span className="col-start-1 row-start-1 min-w-0 overflow-hidden">
        {cut === null ? text : `${text.slice(0, cut.head)}${ELLIPSIS}${text.slice(cut.tail)}`}
      </span>
      <span ref={measureRef} aria-hidden className="invisible col-start-1 row-start-1 min-w-0 overflow-hidden">
        {`${text}${ELLIPSIS}`}
      </span>
    </span>
  );
}
