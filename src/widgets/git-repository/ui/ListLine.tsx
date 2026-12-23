import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

/**
 * One line of a windowed column, placed by its known top. Its place never eases: reduced motion gives every
 * element a transition of a moment, which would paint the old place for one frame.
 */
export function ListLine({ top, height, className, children, ...rest }: {
  top: number;
  height: number;
  className?: string;
  children?: ReactNode;
} & Omit<React.ComponentProps<"li">, "style">) {
  const place: CSSProperties = { height, transform: `translateY(${top}px)` };
  return (
    <li {...rest} style={place} className={cn("absolute inset-x-0 top-0 flex transition-none", className)}>
      {children}
    </li>
  );
}

/** A folder or a day over the rows it holds: 24 high, at the foot of its line's 34. */
export function ListHeading({ top, height, text, live = false, className, ...rest }: {
  top: number;
  height: number;
  text: string;
  live?: boolean;
  className?: string;
  "data-line"?: React.Key;
}) {
  return (
    <ListLine {...rest} top={top} height={height} className="items-end">
      <span role={live ? "status" : undefined} title={text} className={cn("min-w-0 truncate pb-1 text-label leading-label text-[color:var(--color-text-tertiary)]", className)}>
        {text}
      </span>
    </ListLine>
  );
}
