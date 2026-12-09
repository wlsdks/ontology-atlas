import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

/**
 * The map's recent-change mark: a dashed teal ring around a glyph, so a change reads by shape and
 * not by the teal ink alone, which sits too close to the default ink to tell apart by colour.
 */
export function RecentRing({ on, children, className }: { on: boolean; children: ReactNode; className?: string }) {
  return (
    <span
      data-recent-ring={on ? "true" : undefined}
      className={cn(
        "inline-flex shrink-0 rounded-full",
        on && "outline-[1.5px] outline-offset-[1.5px] outline-dashed outline-[color:var(--map-recent-change)]",
        className,
      )}
    >
      {children}
    </span>
  );
}
