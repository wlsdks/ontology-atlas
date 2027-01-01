import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

/** A row of the figure: whose it is and how it stands, and beside that its part of the one axis. */
export function FigureRow({ as: Box = "div", isSlim, testId, className, name, nameInk = "text-[color:var(--color-text-primary)]", says, saysInk = "text-[color:var(--color-text-secondary)]", children }: {
  as?: "div" | "li";
  isSlim: boolean;
  testId?: string;
  className?: string;
  name: string;
  nameInk?: string;
  says: string | null;
  saysInk?: string;
  children?: ReactNode;
}) {
  return (
    <Box data-testid={testId} className={cn("grid h-12 items-center px-2 text-body", isSlim ? "grid-cols-[11.5rem_minmax(0,1fr)]" : "grid-cols-[14.75rem_minmax(0,1fr)]", className)}>
      <div className="min-w-0 pr-3">
        <p title={name} className={cn("truncate font-[var(--font-weight-emphasis)]", nameInk)}>{name}</p>
        {says === null ? null : <p title={says} className={cn("truncate", saysInk)}>{says}</p>}
      </div>
      {children}
    </Box>
  );
}
