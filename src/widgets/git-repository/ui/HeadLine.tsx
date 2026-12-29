import { createContext, use } from "react";

import { cn } from "@/shared/lib/cn";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { GitPlace } from "../lib/git-place";
import { PLACE_GLYPH } from "./side/place-glyph";

const Folded = createContext(false);
/** Over the open place: the sidebar that would name it is folded, or lies over the page. */
export const SideFoldedOver = Folded.Provider;
export const useIsSideFolded = (): boolean => use(Folded);

/** The name over the list, wherever it stands. */
export const HEAD_NAME = "text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]";
/** The search lies over this line while it is open, so nothing under it is seen or takes the keyboard. */
export const UNDER_SEARCH = "in-data-searching:invisible";

/** Over a list that has no head of its own, while the sidebar that would name it is folded: what the list is of. */
export function HeadLine({ kind, name, className }: { kind: GitPlace["kind"]; name: string; className?: string | null }) {
  const isFolded = useIsSideFolded();
  if (!isFolded) return null;
  const Glyph = PLACE_GLYPH[kind];
  return (
    <div data-testid="git-head-line" className={cn("flex h-11 shrink-0 items-center pt-1", UNDER_SEARCH, className)}>
      <Glyph aria-hidden size={ICON_SIZE.md} className="mr-4.75 ml-1.5 shrink-0 text-[color:var(--color-text-secondary)]" />
      <h2 className={cn("truncate", HEAD_NAME)}>{name}</h2>
    </div>
  );
}
