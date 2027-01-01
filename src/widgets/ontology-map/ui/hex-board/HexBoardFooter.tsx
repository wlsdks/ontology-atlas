import type { ReactNode, Ref } from "react";
import { Box, ListChecks, Type } from "lucide-react";
import { cn } from "@/shared/lib/cn";
import { Chip } from "@/shared/ui/controls/controls";
import type { HexBoardLabels } from "./hex-board-labels";

/** Shown where the longest language has its three labels in one line. */
const WIDE_ONLY = "hidden @min-[28rem]/board:inline";

/**
 * The board's bottom strip: the stale-only, regions-only and relief toggles, with the legend below.
 * It stands one chrome tile above the map's bottom row, which shares its inset, so a wide legend
 * never runs under the coverage fact or the camera group. Until the board has its first layout
 * the legend has nothing to count, so the strip keeps its box hidden and then fades in whole.
 * Between the concept list and a panel in a small window the toggles are their signs alone, and the
 * legend steps out.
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
        "absolute bottom-[calc(var(--topology-relation-legend-bottom-inset)+var(--chrome-tile-size)+8px)] left-[calc(var(--map-safe-inset-left)*1px)] right-[calc(max(var(--map-safe-inset-right)*1px,var(--map-panel-reach,0px))+var(--agent-dock-reach,0px))] @container/board flex flex-col items-center gap-2",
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
            title={labels.staleOnly}
            aria-label={labels.staleOnly}
            aria-pressed={staleOnly}
            onClick={onToggleStale}
          >
            <ListChecks aria-hidden className="size-3.5" />
            <span className={WIDE_ONLY}>{labels.staleOnly}</span>
          </Chip>
        ) : null}
        <Chip
          size="md"
          tone={regionsOnly ? "strong" : "secondary"}
          active={regionsOnly}
          hoverSurface="lift"
          data-testid="hex-board-regions-only"
          title={labels.regionsOnly}
          aria-label={labels.regionsOnly}
          aria-pressed={regionsOnly}
          onClick={onToggleRegions}
        >
          <Type aria-hidden className="size-3.5" />
          <span className={WIDE_ONLY}>{labels.regionsOnly}</span>
        </Chip>
        <Chip
          size="md"
          tone={relief ? "strong" : "secondary"}
          active={relief}
          hoverSurface="lift"
          data-testid="hex-board-relief"
          title={labels.relief}
          aria-label={labels.relief}
          aria-pressed={relief}
          onClick={onToggleRelief}
        >
          <Box aria-hidden className="size-3.5" />
          <span className={WIDE_ONLY}>{labels.relief}</span>
        </Chip>
      </div>
      <div className="hidden max-w-full @min-[28rem]/board:block">{legend}</div>
    </div>
  );
}
