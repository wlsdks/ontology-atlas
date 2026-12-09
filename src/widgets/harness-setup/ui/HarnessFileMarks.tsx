import { cn } from '@/shared/lib/cn';

import type { FileMarkKind, FileMarks } from '../lib/file-marks';

const MARK_CLASS: Readonly<Record<FileMarkKind, string>> = Object.freeze({
  filled: 'size-2 rounded-full bg-[color:var(--color-text-tertiary)]',
  empty: 'size-2 rounded-full border-[1.5px] border-[color:var(--color-text-quaternary)]',
  missing: 'mx-px size-[7px] rotate-45 border-[1.5px] border-[color:var(--color-amber-source-a90)]',
  split:
    'size-2 rounded-full border-[1.5px] border-[color:var(--color-text-tertiary)] bg-[linear-gradient(90deg,var(--color-text-tertiary)_50%,transparent_50%)]',
  slot: 'size-2 rounded-full border border-dashed border-[color:var(--color-text-quaternary)]',
});

/** One mark, as a list row or a cell draws it; `strong` is the selected cell's brighter ink. */
export function HarnessFileMark({ kind, strong = false, title }: { kind: FileMarkKind; strong?: boolean; title?: string }) {
  return (
    <span
      aria-hidden
      title={title}
      data-harness-mark={kind}
      className={cn('block shrink-0', MARK_CLASS[kind], strong && kind === 'filled' && 'bg-[color:var(--color-text-primary)]')}
    />
  );
}

/** A cell's marks: one per item, then `+n` past the cap. The cell's own name carries the meaning. */
export function HarnessFileMarks({ marks, strong, missingTitle }: { marks: FileMarks; strong: boolean; missingTitle: string }) {
  return (
    <span aria-hidden className="flex min-h-2 flex-wrap items-center gap-1">
      {marks.marks.map((kind, index) => (
        <HarnessFileMark key={index} kind={kind} strong={strong} title={kind === 'missing' ? missingTitle : undefined} />
      ))}
      {marks.overflow > 0 ? (
        <span className="text-caption leading-caption tabular-nums text-[color:var(--color-text-tertiary)]">+{marks.overflow}</span>
      ) : null}
    </span>
  );
}
