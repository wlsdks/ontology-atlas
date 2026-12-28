import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

import { CutName } from "./CutName";

/** A longer name is cut in its middle, for a list of 376 holds about this much. */
const WHOLE_UP_TO = 40;
const KEPT_END = 14;

/** Over the list: what the sidebar's open entry is, and what can be done with it. */
export function PlaceHead({ name, facts, children, className }: {
  name: string;
  /** `null` while nothing is known to say; the line is kept, so the presses under it stay put. */
  facts: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header data-testid="git-place-head" className={cn("shrink-0 pt-3.5 pr-5 pb-3", className)}>
      <h2 className="flex h-5 items-center">
        <CutName name={name} wholeUpTo={WHOLE_UP_TO} keepEnd={KEPT_END} className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" />
      </h2>
      <p data-testid="git-place-facts" className="mt-0.5 min-h-5 text-body text-pretty text-[color:var(--color-text-tertiary)]">{facts}</p>
      {children ? <div className="mt-2.5 flex flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  );
}
