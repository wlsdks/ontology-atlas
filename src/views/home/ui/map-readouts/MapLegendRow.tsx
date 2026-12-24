import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { ChromeDivider } from "@/shared/ui/controls/chrome-group";
import { bottomRowRoom } from "../../lib/map-analysis/coverage-fact";

interface MapLegendRowProps {
  /** Receives the element the flat map's key renders its marks into. */
  keySlotRef: (element: HTMLDivElement | null) => void;
  /** The coverage fact, or null when it has nothing to say. */
  coverage: ReactNode;
  /** The camera group, which owns the row's right end. */
  camera: ReactNode;
  /** Reports whether the coverage fact stands on the row; hidden, the folder popover carries it. */
  onCoverageShownChange?: (shown: boolean) => void;
  /**
   * The map that writes the keys has not mounted yet, or the fact's share is still asked for: the
   * legend keeps its place unseen, so it first shows whole rather than widening a moment later.
   */
  pending?: boolean;
  /** A lens owns the map and keys its own marks in its panel: the legend steps out, the camera stays. */
  folded?: boolean;
  /** A panel stands at the map's right: the legend keeps to the map it leaves, and the camera's end to its place. */
  besidePanel?: boolean;
  className?: string;
}

/** The width of the panels that take the map's right, with the row's own gap before them. */
const BESIDE_PANEL = {
  row: "mr-[calc(var(--map-panel-width)+0.75rem)]",
  camera: "absolute bottom-0 right-[calc((var(--map-panel-width)+0.75rem)*-1)]",
} as const;

/** How much taller than one row the wrapped legend stands; INDEX and the lens above it end that much higher. */
const LEGEND_WRAP_VAR = "--topology-legend-wrap";

function horizontalChromePx(element: HTMLElement): number {
  const style = getComputedStyle(element);
  return ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"]
    .reduce((sum, side) => sum + (Number.parseFloat(style[side as "paddingLeft"]) || 0), 0);
}

/** The keys' width on one line: every mark and the gaps between them. */
function keysOnOneLinePx(slot: HTMLElement): number {
  // A key's held place counts: it stands at the key's width while the key waits for its answer.
  const keys = [...slot.querySelectorAll<HTMLElement>("[data-legend-key], [data-legend-slot]")];
  if (keys.length === 0) return 0;
  const list = keys[0]!.parentElement;
  const gap = list ? Number.parseFloat(getComputedStyle(list).columnGap) || 0 : 0;
  return keys.reduce((sum, key) => sum + key.offsetWidth, 0) + gap * (keys.length - 1);
}

/**
 * The map's bottom row, one surface per job: at the left inset how much of the code is on the map
 * and what the marks mean, at the right the camera group. One flex row, so the two never overlap;
 * the scope line and the coverage fact each stand whole on the row or are not drawn at all, never
 * clipped, so the keys keep to one line. The fact leads, so keys that arrive with the map's evidence join at the end and move nothing.
 */
export function MapLegendRow({ keySlotRef, coverage, camera, onCoverageShownChange, pending = false, folded = false, besidePanel = false, className }: MapLegendRowProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const legendRef = useRef<HTMLDivElement | null>(null);
  const slotRef = useRef<HTMLDivElement | null>(null);
  const attachSlot = useCallback((element: HTMLDivElement | null) => {
    slotRef.current = element;
    keySlotRef(element);
  }, [keySlotRef]);
  const coverageRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<HTMLDivElement | null>(null);
  const [coverageFits, setCoverageFits] = useState(true);
  const [scopeFits, setScopeFits] = useState(true);
  const hasCoverage = coverage !== null && coverage !== undefined;

  useLayoutEffect(() => {
    const row = rowRef.current;
    const legend = legendRef.current;
    const slot = slotRef.current;
    if (!row || !legend || !slot || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      // The legend takes the map chrome's wide-screen zoom; its own widths count at the drawn size.
      const zoom = legend.offsetWidth > 0 ? legend.getBoundingClientRect().width / legend.offsetWidth : 1;
      const scope = cameraRef.current?.querySelector<HTMLElement>("[data-camera-scope]") ?? null;
      const scopePx = scope?.getBoundingClientRect().width ?? 0;
      // Beside a panel the group stands outside the row, so the legend has it whole.
      const cameraWhole = besidePanel ? 0 : cameraRef.current?.getBoundingClientRect().width ?? 0;
      // Hidden, the scope line is out of flow and the group is already measured without it.
      const scopeInFlow = scope !== null && getComputedStyle(scope).position !== "absolute";
      const room = bottomRowRoom({
        rowPx: row.clientWidth,
        rowGapPx: Number.parseFloat(getComputedStyle(row).columnGap) || 0,
        cameraPx: Math.max(0, cameraWhole - (scopeInFlow ? scopePx : 0)),
        scopePx,
        legendChromePx: horizontalChromePx(legend) * zoom,
        keysPx: keysOnOneLinePx(slot) * zoom,
        coveragePx: (coverageRef.current?.offsetWidth ?? 0) * zoom,
      });
      setCoverageFits(room.coverage);
      setScopeFits(room.scope);
    };
    const resize = new ResizeObserver(measure);
    for (const element of [row, slot, coverageRef.current, cameraRef.current]) if (element) resize.observe(element);
    // The keys change with the selection without changing the slot's own box when they wrap.
    const keys = new MutationObserver(measure);
    keys.observe(slot, { childList: true, subtree: true });
    // The scope line's words change with the scope; out of flow, its width moves no box observed above.
    if (cameraRef.current) keys.observe(cameraRef.current, { childList: true, subtree: true, characterData: true });
    measure();
    return () => {
      resize.disconnect();
      keys.disconnect();
    };
  }, [hasCoverage, besidePanel]);

  useLayoutEffect(() => {
    const legend = legendRef.current;
    if (!legend || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const publish = () => {
      const oneRow = Number.parseFloat(getComputedStyle(legend).minHeight) || 0;
      root.style.setProperty(LEGEND_WRAP_VAR, `${Math.max(0, legend.offsetHeight - oneRow)}px`);
    };
    const resize = new ResizeObserver(publish);
    resize.observe(legend);
    publish();
    return () => {
      resize.disconnect();
      root.style.removeProperty(LEGEND_WRAP_VAR);
    };
  }, []);

  const coverageShown = hasCoverage && coverageFits;
  useLayoutEffect(() => {
    onCoverageShownChange?.(coverageShown || !hasCoverage);
  }, [coverageShown, hasCoverage, onCoverageShownChange]);
  useLayoutEffect(() => () => onCoverageShownChange?.(true), [onCoverageShownChange]);

  return (
    <div
      ref={rowRef}
      data-testid="map-bottom-row"
      data-scope-fits={scopeFits ? "true" : "false"}
      className={cn("group/bottom-row pointer-events-none flex items-end gap-3", besidePanel && BESIDE_PANEL.row, className)}
    >
      <div
        ref={legendRef}
        data-testid="map-legend"
        data-toast-wall="bottom"
        data-chrome-group="legend-coverage"
        data-map-name-obstacle=""
        data-coverage-shown={coverageShown ? "true" : "false"}
        data-folded={folded || undefined}
        // Drawn only from `md` and only with something to say: a key, or the coverage fact.
        className={cn(
          "topology-ui-scale group/legend relative hidden min-h-[var(--chrome-tile-size)] min-w-0 items-center whitespace-nowrap rounded-[var(--chrome-radius)] border border-[color:var(--chrome-border)] bg-[color:var(--chrome-surface)] px-[var(--chrome-group-inset)] text-label text-[color:var(--color-text-tertiary)] shadow-[var(--chrome-shadow)]",
          !folded && "has-[[data-legend-key]]:flex",
          !folded && coverageShown && "flex",
          // Shown whole, once: the fact and the keys fade in together.
          pending ? "invisible" : "map-overlay-in",
        )}
        aria-hidden={pending || undefined}
      >
        {hasCoverage ? (
          <div
            ref={coverageRef}
            // Out of flow while it does not fit, so its width stays measurable and nothing of it shows.
            className={cn(
              "pointer-events-auto flex shrink-0 items-center",
              !coverageFits && "invisible absolute left-0 top-0",
            )}
            aria-hidden={coverageFits ? undefined : true}
            inert={!coverageFits || undefined}
          >
            {coverage}
            <ChromeDivider className="hidden group-has-[[data-legend-key]]/legend:block" />
          </div>
        ) : null}
        <div ref={attachSlot} className="flex min-w-0" />
      </div>
      {/* The camera group keeps the row's right end with no legend beside it too. */}
      <div ref={cameraRef} data-map-corner="bottom-right" className={cn("ml-auto flex shrink-0 items-center", besidePanel && BESIDE_PANEL.camera)}>{camera}</div>
    </div>
  );
}
