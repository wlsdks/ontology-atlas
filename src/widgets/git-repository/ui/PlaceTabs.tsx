import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { RowButton } from "@/shared/ui";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";

import { placeId } from "../lib/git-place";
import { CheckCounts, useCheckCounts } from "./github/CheckCounts";
import type { usePlacesOver } from "./PlacesOver";
import { usePlaceName } from "./side/place-name";

const MOST_FILES = 99;
const EMPHASIS = "font-[var(--font-weight-emphasis)]";
const IN_THE_SAME_CELL = "col-start-1 row-start-1";

/** The page's own places side by side. A press changes the address, so these are links in all but the element, not tabs. What the list has no width for goes to a second line, whole. */
export function PlaceTabs({ rows, open, reading, isCovered, onOpen }: NonNullable<ReturnType<typeof usePlacesOver>>) {
  const t = useTranslations("atlasGit.side");
  const nameOf = usePlaceName(reading);
  const checks = useCheckCounts();
  return (
    <nav aria-label={t("title")} data-testid="git-places" className={cn("-ml-2 min-w-0 flex-1", isCovered && "invisible")}>
      <ul className="flex flex-wrap items-center gap-x-0 gap-y-0.5">
        {rows.map(({ key, place, count }) => {
          const name = nameOf(place);
          const isOpen = place.kind === open.kind;
          const spoken = [name, count === null ? null : t("files", { count }), place.kind === "github" ? checks.words : null].filter(Boolean).join(", ");
          return (
            <li key={key} className="shrink-0">
              <RowButton
                aria-label={spoken}
                aria-current={isOpen ? "page" : undefined}
                data-place={placeId(place)}
                onClick={() => onOpen(place)}
                className={cn(
                  "h-7 min-h-0 w-auto gap-1.5 rounded-card px-2 py-0 text-body whitespace-nowrap",
                  isOpen ? cn(GIT_ROW_OPEN, "text-[color:var(--color-text-primary)]") : "text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]",
                )}
              >
                <span data-place-name="" className="grid">
                  <span className={cn(IN_THE_SAME_CELL, isOpen && EMPHASIS)}>{name}</span>
                  {/* Its other weight, so that it is as wide open as closed and moves none beside it. Hangul is the wider one in the lighter weight. */}
                  <span aria-hidden className={cn(IN_THE_SAME_CELL, "invisible h-0", !isOpen && EMPHASIS)}>{name}</span>
                </span>
                {count === null ? null : <span data-place-count="" className="shrink-0 text-label font-normal text-[color:var(--color-text-primary)] tabular-nums">{count > MOST_FILES ? `${MOST_FILES}+` : count}</span>}
                {place.kind === "github" ? <CheckCounts className="ml-0 gap-2" /> : null}
              </RowButton>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
