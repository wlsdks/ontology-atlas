import { useLayoutEffect, useRef, type RefObject } from "react";
import { History } from "lucide-react";
import { ChromeSegment } from "@/shared/ui/controls/chrome-group";
import { focusWithoutTooltip, Tooltip } from "@/shared/ui/hints/tooltip";

export const VISITS_PANEL_ID = "topology-visits-panel";

export interface TopologyTrailChipProps {
  label: string;
  /** What the history is, under the pointer and on focus. */
  hint: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  /** A list stands on the map, which the hint would cover. */
  mapPanelOpen: boolean;
  /** The View segment, whose menu opens the same list where this chip has folded away. */
  viewSegmentRef: RefObject<HTMLElement | null>;
}

/** The visits chip in the map's top row. A press opens or closes the list of visits, and focus comes back here from it. */
export function TopologyTrailChip({ label, hint, count, open, onToggle, mapPanelOpen, viewSegmentRef }: TopologyTrailChipProps) {
  const chipRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(open);
  useLayoutEffect(() => {
    const closed = wasOpenRef.current && !open;
    wasOpenRef.current = open;
    if (!closed) return;
    const focused = document.activeElement;
    const focusIsLost = focused === null || focused === document.body || document.getElementById(VISITS_PANEL_ID)?.contains(focused) === true;
    if (!focusIsLost) return;
    const chip = chipRef.current;
    focusWithoutTooltip(chip && chip.offsetWidth > 0 ? chip : viewSegmentRef.current);
  }, [open, viewSegmentRef]);
  return (
    <Tooltip content={hint} side="bottom" showsWhen={() => !mapPanelOpen}>
      <ChromeSegment
        ref={chipRef}
        className="topology-chrome-in pointer-events-auto shrink-0 tabular-nums group-data-[toolbar-folded~=history-chip]/map-toolbar:hidden"
        icon={<History aria-hidden />}
        active={open}
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={open ? VISITS_PANEL_ID : undefined}
        aria-label={label}
        data-testid="topology-trail-chip-trigger"
      >
        <span className="group-data-[toolbar-folded~=history-word]/map-toolbar:hidden">{label}</span>
        <span className="hidden group-data-[toolbar-folded~=history-word]/map-toolbar:inline">{count}</span>
      </ChromeSegment>
    </Tooltip>
  );
}
