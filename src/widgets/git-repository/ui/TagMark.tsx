import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

/** Pointed on its left, with a hole cut out of its ground. */
const SHAPE = "h-[18px] rounded-r-micro bg-[color:var(--git-tag-ground)] pr-[7px] pl-[14px] text-[color:var(--git-tag)] [clip-path:polygon(0_50%,6px_0,100%_0,100%_100%,6px_100%)] [mask-image:radial-gradient(circle_at_8.5px_50%,transparent_1.75px,black_2.25px)] forced-colors:rounded-micro forced-colors:border forced-colors:pl-[7px] forced-colors:[clip-path:none] forced-colors:[mask-image:none]";

/** A tag, in the one form a tag has in Git: a label with its hole, and how many more stand on the same commit. */
export function TagMark({ id, title, more = 0, className, children }: { id?: string; title: string; more?: number; className?: string; children: ReactNode }) {
  return (
    <span id={id} title={title} data-testid="git-tag" className={cn("flex min-w-0 shrink-0 items-center gap-1.5 text-label", className)}>
      <span className={cn("min-w-0 truncate font-[var(--font-weight-emphasis)] leading-[18px] tabular-nums", SHAPE)}>{children}</span>
      {more === 0 ? null : <span className="shrink-0 text-[color:var(--color-text-tertiary)]">+{more}</span>}
    </span>
  );
}
