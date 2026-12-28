import { cn } from '@/shared/lib/cn';

/** A name this long or shorter is written whole. */
const WHOLE_UP_TO = 16;
/** The signs of its end that never give way: two branches often differ there alone. */
const KEPT_AT_END = 8;

/** Where a long name gives way: before a word of its end where there is one. */
function cutOf(name: string): number {
  if (name.length <= WHOLE_UP_TO) return name.length;
  const end = name.length - KEPT_AT_END;
  const word = name.lastIndexOf('-', end);
  return word > 0 ? word : end;
}

/** A branch in mono, its folder quieter than its name; a long one gives way in its middle. `found` is marked in it. */
export function BranchName({ name, found = '', className }: { name: string; found?: string; className?: string }) {
  const folder = name.slice(0, name.indexOf('/') + 1);
  const own = name.slice(folder.length);
  const cut = cutOf(own);
  const at = found === '' ? -1 : name.toLowerCase().indexOf(found.toLowerCase());
  return (
    <span title={name} className={cn('flex min-w-0 whitespace-pre font-mono', className)}>
      {at === -1 ? (
        <>
          {folder === '' ? null : <span className="flex-none text-[color:var(--color-text-tertiary)]">{folder}</span>}
          <span className="min-w-0 truncate">{own.slice(0, cut)}</span>
          {cut < own.length ? <span className="flex-none">{own.slice(cut)}</span> : null}
        </>
      ) : (
        <span className="min-w-0 truncate">
          {name.slice(0, at)}
          <mark className="bg-transparent text-[color:var(--color-indigo-hover)]">{name.slice(at, at + found.length)}</mark>
          {name.slice(at + found.length)}
        </span>
      )}
    </span>
  );
}
