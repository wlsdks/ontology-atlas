import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

/** Of a long name this much of the end never gives way: two branches often differ there alone. */
const KEPT_AT_END = 8;
/** Its last word stands whole up to this long. */
const MOST_AT_END = 16;

/** Where a long name gives way: before a word of its end where there is a short one. */
function cutOf(name: string): number {
  if (name.length <= MOST_AT_END) return name.length;
  const end = name.length - KEPT_AT_END;
  const word = name.lastIndexOf('-', end);
  return word >= name.length - MOST_AT_END ? word : end;
}

/** A branch in mono, its folder quieter than its name; a long one gives way in its middle. `found` is marked in it. */
export function BranchName({ name, found = '', className }: { name: string; found?: string; className?: string }) {
  const folderEnd = name.indexOf('/') + 1;
  const cut = cutOf(name);
  const at = found === '' ? -1 : name.toLowerCase().indexOf(found.toLowerCase());
  const marked = at === -1 ? null : { from: at, to: at + found.length };
  const partOf = (from: number, to: number): ReactNode[] => {
    const turns = [from, folderEnd, marked?.from ?? from, marked?.to ?? from, to].filter((turn) => turn >= from && turn <= to).sort((one, other) => one - other);
    return turns.slice(0, -1).flatMap((start, index) => {
      const end = turns[index + 1]!;
      if (start === end) return [];
      const text = name.slice(start, end);
      if (marked && start >= marked.from && end <= marked.to) return [<mark key={start} className="bg-transparent text-[color:var(--color-indigo-hover)]">{text}</mark>];
      return [<span key={start} className={marked === null && end <= folderEnd ? 'text-[color:var(--color-text-tertiary)]' : undefined}>{text}</span>];
    });
  };
  return (
    <span title={name} className={cn('flex min-w-0 whitespace-pre font-mono', className)}>
      <span className="min-w-0 truncate">{partOf(0, cut)}</span>
      {cut < name.length ? <span className="flex-none">{partOf(cut, name.length)}</span> : null}
    </span>
  );
}
