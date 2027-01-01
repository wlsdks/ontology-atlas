import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { RowButton } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { placeId } from "../lib/git-place";
import { CheckCounts, useCheckCounts } from "./github/CheckCounts";
import type { usePlacesOver } from "./PlacesOver";
import { PLACE_GLYPH } from "./side/place-glyph";
import { usePlaceName } from "./side/place-name";

/** So many names have room in the narrowest list. */
const ALWAYS_NAMED = 3;
const MOST_FILES = 99;
const IN_THE_SAME_CELL = "col-start-1 row-start-1";

/** The page's own places side by side. A press changes the address, so these are links in all but the element, not tabs. */
export function PlaceTabs({ rows, open, reading, isCovered, onOpen }: NonNullable<ReturnType<typeof usePlacesOver>>) {
  const t = useTranslations("atlasGit.side");
  const nameOf = usePlaceName(reading);
  const checks = useCheckCounts();
  const isCrowded = rows.length > ALWAYS_NAMED;
  return (
    <nav aria-label={t("title")} data-testid="git-places" className={cn("@container/places -ml-2 min-w-0 flex-1", isCovered && "invisible")}>
      <ul className="flex items-center gap-0.5">
        {rows.map(({ key, place, count }) => {
          const name = nameOf(place);
          const isOpen = place.kind === open.kind;
          const isMarked = isCrowded && !isOpen;
          const Glyph = PLACE_GLYPH[place.kind];
          const spoken = [name, count === null ? null : t("files", { count }), place.kind === "github" ? checks.words : null].filter(Boolean).join(", ");
          return (
            <li key={key} className={isOpen && isCrowded ? "min-w-0" : "shrink-0"}>
              <Tooltip content={name} description={null} showsWhen={(press) => press.querySelector("svg[data-place-glyph]")?.getClientRects().length === 1}>
                <RowButton
                  aria-label={spoken}
                  aria-current={isOpen ? "page" : undefined}
                  data-place={placeId(place)}
                  onClick={() => onOpen(place)}
                  className={cn(
                    "h-7 min-h-0 w-auto max-w-full gap-1.5 rounded-card px-2 py-0 text-body whitespace-nowrap",
                    isOpen ? cn(GIT_ROW_OPEN, "text-[color:var(--color-text-primary)]") : "text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]",
                  )}
                >
                  {isMarked ? <Glyph data-place-glyph="" aria-hidden size={ICON_SIZE.md} className="hidden shrink-0 @max-[35rem]/places:block" /> : null}
                  <span data-place-name="" className={cn("grid min-w-0", isMarked && "@max-[35rem]/places:sr-only")}>
                    <span className={cn(IN_THE_SAME_CELL, "min-w-0 truncate", isOpen && "font-[var(--font-weight-emphasis)]")}>{name}</span>
                    {/* As wide as it is once open, so that opening it moves none beside it. */}
                    <span aria-hidden className={cn(IN_THE_SAME_CELL, "invisible h-0 min-w-0 overflow-hidden font-[var(--font-weight-emphasis)]")}>{name}</span>
                  </span>
                  {count === null ? null : <span data-place-count="" className="shrink-0 text-label font-normal text-[color:var(--color-text-primary)] tabular-nums">{count > MOST_FILES ? `${MOST_FILES}+` : count}</span>}
                  {place.kind === "github" ? <CheckCounts className="ml-0 gap-2" /> : null}
                </RowButton>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
