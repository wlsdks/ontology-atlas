import { useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { Tooltip } from '../hints/tooltip';
import type { BlockScale } from './block-scale';

export interface FileBlock {
  path: string;
  /** Lines added and removed together. */
  lines: number;
  /** Its path and what changed, for whoever points at it or reads it aloud. */
  says: ReactNode;
}

const STEPS: Readonly<Record<string, (at: number, count: number) => number>> = {
  ArrowRight: (at) => at + 1,
  ArrowDown: (at) => at + 1,
  ArrowLeft: (at) => at - 1,
  ArrowUp: (at) => at - 1,
  Home: () => 0,
  End: (_, count) => count - 1,
};

/** The files of one place as blocks, each as long as what changed in it. One stop for Tab; the arrows walk the files. */
export function FileBlocks({ label, files, scale, isLoud = false }: { label: string; files: readonly FileBlock[]; scale: BlockScale; isLoud?: boolean }) {
  const [walked, setWalked] = useState(0);
  const stop = Math.min(walked, files.length - 1);
  const walk = (event: KeyboardEvent<HTMLUListElement>) => {
    const next = STEPS[event.key]?.(stop, files.length);
    const block = next === undefined ? null : event.currentTarget.children[next];
    if (!(block instanceof HTMLElement)) return;
    event.preventDefault();
    setWalked(next!);
    block.focus();
  };
  return (
    <ul
      aria-label={label}
      data-small={scale.isSmall || undefined}
      onKeyDown={walk}
      style={{ '--share': `${scale.sharePercent.toFixed(4)}%` } as CSSProperties}
      className={cn('file-blocks flex min-w-0 flex-wrap content-start gap-[var(--file-block-gap)]', scale.isSmall ? 'py-1.75' : 'py-[4.5px]')}
    >
      {files.map(({ path, lines, says }, at) => (
        <Tooltip key={path} content={says}>
          <li
            tabIndex={at === stop ? 0 : -1}
            onFocus={() => setWalked(at)}
            style={{ '--lines': lines } as CSSProperties}
            className={cn(
              'file-block motion-swap-in outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
              isLoud && 'bg-[color:var(--color-status-warning)]',
            )}
          >
            <span className="sr-only">{says}</span>
          </li>
        </Tooltip>
      ))}
    </ul>
  );
}
