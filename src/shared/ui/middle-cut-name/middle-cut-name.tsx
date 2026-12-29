import { useId } from 'react';
import { cn } from '@/shared/lib/cn';
import { pathName } from '@/shared/lib/path-name';

/** Where a file name's middle gives way: the name's tail kept whole, and the length written whole. */
function middleCut(name: string, keepEnd: number, wholeUpTo: number): number {
  if (name.length <= wholeUpTo) return 0;
  const cut = name.length - keepEnd;
  // Never between the two halves of one sign, as an emoji is.
  return /[\uDC00-\uDFFF]/.test(name[cut] ?? '') ? cut - 1 : cut;
}

/** A name whose middle gives way first, drawn only: what is around it says the name. */
export function MiddleCut({ name, keepEnd, wholeUpTo = keepEnd }: { name: string; keepEnd: number; wholeUpTo?: number }) {
  const cut = middleCut(name, keepEnd, wholeUpTo);
  return (
    <>
      {cut > 0 ? <span className="min-w-0 truncate">{name.slice(0, cut)}</span> : null}
      <span className={cut > 0 ? 'flex-none whitespace-pre' : 'min-w-0 truncate'}>{name.slice(cut)}</span>
    </>
  );
}

/**
 * A file's or an untracked folder's name alone, its middle giving way first so the ending and extension stay readable; a name
 * written whole gives way at its end in a row too narrow for it. The full path is its title and its
 * description, unless the control around it says them.
 */
export function MiddleCutName({ path, keepEnd, wholeUpTo = keepEnd, isSaidAround = false, testId, className }: {
  path: string;
  /** Characters of the name's end that never give way: a word's tail and the extension. */
  keepEnd: number;
  /** A name this long or shorter is written whole, so a cut never leaves a stub that reads as another name. */
  wholeUpTo?: number;
  /** The control it stands in says the name and path itself, so the two pieces are drawn only. */
  isSaidAround?: boolean;
  testId: string;
  className?: string;
}) {
  const pathId = useId();
  const pieces = <MiddleCut name={pathName(path).name} keepEnd={keepEnd} wholeUpTo={wholeUpTo} />;
  if (isSaidAround) return <span aria-hidden className={cn('flex min-w-0', className)} data-testid={testId}>{pieces}</span>;
  return (
    <>
      <span className={cn('flex min-w-0', className)} title={path} aria-describedby={pathId} data-testid={testId}>{pieces}</span>
      <span id={pathId} hidden>{path}</span>
    </>
  );
}
