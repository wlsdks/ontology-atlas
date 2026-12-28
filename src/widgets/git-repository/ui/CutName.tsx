import { cn } from "@/shared/lib/cn";

/** A branch, tag or stash by its name: a long one gives way in its middle, so what tells it from its neighbours stays. */
export function CutName({ name, title = name, wholeUpTo, keepEnd, className }: {
  name: string;
  title?: string;
  wholeUpTo: number;
  /** Characters of the end that never give way. */
  keepEnd: number;
  className?: string;
}) {
  const isLong = name.length > wholeUpTo;
  return (
    <span title={title} className={cn("flex min-w-0 whitespace-nowrap", className)}>
      {isLong ? <span className="sr-only">{name}</span> : null}
      <span aria-hidden={isLong || undefined} className="min-w-0 truncate">{isLong ? name.slice(0, -keepEnd) : name}</span>
      {isLong ? <span aria-hidden className="shrink-0 whitespace-pre">{name.slice(-keepEnd)}</span> : null}
    </span>
  );
}
