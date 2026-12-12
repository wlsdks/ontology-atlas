import { cn } from '@/shared/lib/cn';

import type { FileMarkKind } from '../lib/file-marks';

const PROBLEM_MARK = 'mx-px size-[7px] rotate-45 border-[1.5px] border-[color:var(--color-amber-source-a90)]';

const MARK_CLASS: Readonly<Record<FileMarkKind, string>> = Object.freeze({
  filled: 'size-2 rounded-full bg-[color:var(--color-text-tertiary)]',
  empty: 'size-2 rounded-full border-[1.5px] border-[color:var(--color-text-quaternary)]',
  missing: PROBLEM_MARK,
  over: PROBLEM_MARK,
  split:
    'size-2 rounded-full border-[1.5px] border-[color:var(--color-text-tertiary)] bg-[linear-gradient(90deg,var(--color-text-tertiary)_50%,transparent_50%)]',
  slot: 'size-2 rounded-full border border-dashed border-[color:var(--color-text-quaternary)]',
});

/** One mark, as a table row draws it; `strong` is the selected row's brighter ink. */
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
