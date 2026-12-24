import { useFormatter } from "use-intl";

import { cn } from "@/shared/lib/cn";

/** Lines added and removed, a side with none not drawn. Quiet for a file that does not go in. */
export function LineCounts({ added, removed, quiet = false, className }: {
  added: number | null;
  removed: number | null;
  quiet?: boolean;
  className?: string;
}) {
  const format = useFormatter();
  if (!added && !removed) return null;
  return (
    <span className={cn("shrink-0 font-mono whitespace-nowrap tabular-nums", quiet && "text-[color:var(--color-text-tertiary)]", className)}>
      {added ? <span className={quiet ? undefined : "text-[color:var(--color-status-success)]"}>+{format.number(added)}</span> : null}
      {added && removed ? " " : null}
      {removed ? <span className={quiet ? undefined : "text-[color:var(--color-danger-text)]"}>−{format.number(removed)}</span> : null}
    </span>
  );
}
