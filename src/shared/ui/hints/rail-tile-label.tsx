import type { ReactNode } from "react";

import { KeyMark } from "@/shared/ui/controls/key-mark";

import { Tooltip } from "./tooltip";

/** Shorter than a hint's: the label is the tile's only visible name. A pointer that crosses the rail still raises none. */
const NAME_DELAY_MS = 200;

/**
 * The name of a tile that draws only its icon, beside it on hover and keyboard focus: the name with the
 * keys that open the place, then what the place is for. The pointer passes through it, and the rail's
 * `TooltipProvider` puts it away as the pointer leaves, so it never stands between a hand and the page.
 */
export function RailTileLabel({
  name,
  hint = null,
  keys,
  testId,
  children,
}: {
  name: string;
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
      // The tile already speaks its name; only what the place is for is new to a screen reader.
      description={hint}
      panelClassName="pointer-events-none max-w-[min(17rem,calc(100vw-6rem))] px-2.5 py-1.5"
      content={
        <span data-testid={testId} className="flex flex-col gap-0.5">
          <span className="flex items-center justify-between gap-3">
            <span className="text-body leading-body font-[var(--font-weight-emphasis)]">{name}</span>
            <span className="flex shrink-0 gap-1 text-[color:var(--color-text-secondary)]">
              {keys.map((key) => <KeyMark key={key}>{key}</KeyMark>)}
            </span>
          </span>
          {hint ? <span className="break-keep text-label leading-label text-[color:var(--color-text-secondary)]">{hint}</span> : null}
        </span>
      }
    >
      {children}
    </Tooltip>
  );
}
