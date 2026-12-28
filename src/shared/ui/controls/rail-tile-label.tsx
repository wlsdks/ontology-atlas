import type { ReactNode } from "react";

import { Tooltip } from "@/shared/ui/hints/tooltip";

import { KeyMark } from "./key-mark";

/** Shorter than a hint's: the label is the tile's only visible name. A pointer that crosses the rail still raises none. */
const NAME_DELAY_MS = 200;

/**
 * The name of a tile that draws only its icon, beside it on hover and keyboard focus: one line, the name
 * and the keys that open the place. What the place is for is spoken alone, since a sentence would lay a
 * box over the page. The pointer passes through it, and the rail's `TooltipProvider` puts it away as the
 * pointer leaves, so it never stands between a hand and the page.
 */
export function RailTileLabel({
  name,
  hint = null,
  keys,
  testId,
  children,
}: {
  name: string;
  /** What the place is for, for a screen reader. */
  hint?: string | null;
  keys: readonly string[];
  testId: string;
  children: ReactNode;
}) {
  return (
    <Tooltip
      side="right"
      withProvider={false}
      delayMs={NAME_DELAY_MS}
      description={hint}
      panelClassName="pointer-events-none px-2.5 py-1.5"
      content={
        <span data-testid={testId} className="flex items-center gap-3 whitespace-nowrap">
          <span className="text-body leading-body font-[var(--font-weight-emphasis)]">{name}</span>
          <span className="flex shrink-0 gap-1 text-[color:var(--color-text-secondary)]">
            {keys.map((key) => <KeyMark key={key}>{key}</KeyMark>)}
          </span>
        </span>
      }
    >
      {children}
    </Tooltip>
  );
}
