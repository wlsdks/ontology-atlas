import { cn } from "@/shared/lib/cn";

/** A branch, tag or stash by its name. Where its room is too narrow the middle gives way, so what tells it from its neighbours stays. */
export function CutName({ name, title = name, keepEnd, className }: {
  name: string;
  title?: string;
  /** Characters of the end that never give way. */
  keepEnd: number;
  className?: string;
}) {
  // A stub of the start says less than the whole name cut at its end.
  const canCut = name.length > keepEnd * 2;
  return (
    <span title={title} className={cn("flex min-w-0 whitespace-nowrap", className)}>
      {canCut ? <span className="sr-only">{name}</span> : null}
      <span aria-hidden={canCut || undefined} className="min-w-0 truncate whitespace-pre">{canCut ? name.slice(0, -keepEnd) : name}</span>
      {canCut ? <span aria-hidden className="shrink-0 whitespace-pre">{name.slice(-keepEnd)}</span> : null}
    </span>
  );
}
