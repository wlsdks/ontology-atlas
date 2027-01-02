import { cn } from "@/shared/lib/cn";

import type { OwnPlace } from "../lib/git-place";
import { usePlacesOver } from "./PlacesOver";
import { PlaceTabs } from "./PlaceTabs";
import { usePlaceName } from "./side/place-name";

/** The name over the list, wherever it stands. */
export const HEAD_NAME = "text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]";
/** The search lies over this line while it is open, so nothing under it is seen or takes the keyboard. */
export const UNDER_SEARCH = "in-data-searching:invisible";

/**
 * Over the list of one of the page's own places, while no sidebar stands beside it: all of them, the open one marked.
 * Its end is kept for History's search in every place, or a place would change its line with the one that is open.
 */
export function HeadLine({ kind, className }: { kind: OwnPlace["kind"]; className?: string | null }) {
  const places = usePlacesOver();
  const nameOf = usePlaceName(places?.reading ?? null);
  if (places === null) return null;
  return (
    <div data-testid="git-head-line" className={cn("flex min-h-11 shrink-0 items-start pt-2.5 pr-10 pb-1.5", UNDER_SEARCH, className)}>
      <h2 className="sr-only">{nameOf({ kind })}</h2>
      <PlaceTabs {...places} />
    </div>
  );
}
