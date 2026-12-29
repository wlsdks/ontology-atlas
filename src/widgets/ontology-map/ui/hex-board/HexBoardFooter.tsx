import type { ReactNode, Ref } from "react";
import { Box, ListChecks, Type } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { Chip } from "@/shared/ui/controls/controls";
import type { HexBoardLabels } from "./hex-board-labels";

/**
 * The board's bottom strip: the stale-only, regions-only and relief toggles, with the legend below.
 * It stands one chrome tile above the map's bottom row, which shares its inset, so a wide legend
 * never runs under the coverage fact or the camera group. Until the board has its first layout
 * the legend has nothing to count, so the strip keeps its box hidden and then fades in whole.
 */
export function HexBoardFooter({
  ref,
  pending,
  labels,
  evidenceMeasured,
  staleOnly,
  regionsOnly,
  relief,
  onToggleStale,
  onToggleRegions,
  onToggleRelief,
  legend,
}: {
  ref: Ref<HTMLDivElement>;
  pending: boolean;
  labels: Pick<HexBoardLabels, "staleOnly" | "regionsOnly" | "relief">;
  evidenceMeasured: boolean;
  staleOnly: boolean;
  regionsOnly: boolean;
  relief: boolean;
  onToggleStale: () => void;
  onToggleRegions: () => void;
  onToggleRelief: () => void;
  legend: ReactNode;
}) {
  return (
    <div
      ref={ref}
      data-testid="hex-board-footer"
      className={cn(
        "absolute bottom-[calc(var(--topology-relation-legend-bottom-inset)+var(--chrome-tile-size)+8px)] left-[calc(var(--map-safe-inset-left)*1px)] right-[calc(var(--map-safe-inset-right)*1px+var(--agent-dock-reach,0px))] flex flex-col items-center gap-2",
        pending ? "invisible" : "map-overlay-in",
      )}
      aria-hidden={pending || undefined}
    >
      <div className="pointer-events-auto flex gap-1 rounded-chip bg-[color:var(--chrome-surface)] p-1">
        {evidenceMeasured ? (
          <Chip
            size="md"
            tone={staleOnly ? "warning" : "secondary"}
            active={staleOnly}
            hoverSurface="lift"
            data-testid="hex-board-stale-only"
            aria-pressed={staleOnly}
            onClick={onToggleStale}
          >
            <ListChecks aria-hidden className="size-3.5" />
            {labels.staleOnly}
          </Chip>
        ) : null}
        <Chip
          size="md"
          tone={regionsOnly ? "strong" : "secondary"}
          active={regionsOnly}
          hoverSurface="lift"
          data-testid="hex-board-regions-only"
          aria-pressed={regionsOnly}
          onClick={onToggleRegions}
        >
          <Type aria-hidden className="size-3.5" />
          {labels.regionsOnly}
        </Chip>
        <Chip
          size="md"
          tone={relief ? "strong" : "secondary"}
          active={relief}
          hoverSurface="lift"
          data-testid="hex-board-relief"
          aria-pressed={relief}
          onClick={onToggleRelief}
        >
          <Box aria-hidden className="size-3.5" />
          {labels.relief}
        </Chip>
      </div>
      {legend}
    </div>
  );
}
