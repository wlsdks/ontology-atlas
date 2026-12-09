import { forwardRef, type KeyboardEvent } from "react";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { cn } from "@/shared/lib/cn";
import type { TileLayout, TileMode } from "../../model/composition-layout";
import { RecentRing } from "./RecentRing";
import { StaleFold } from "./StaleFold";

export interface TileState {
  recent: boolean;
  /** Its code changed after its document: the corner fold. */
  stale: boolean;
  /** Pressed: the selected capability, or the element pointed at inside it. */
  pressed: boolean;
  /** A row beside the map points at this concept. */
  linked: boolean;
}

/**
 * One concept, one tile of one size, so counting tiles counts concepts: its kind glyph and name,
 * then in tile mode one line of fact (a drift, a missing definition, a path, a date or a count).
 * A dashed teal ring round the glyph marks a recent change; a corner fold marks code changed after
 * its document. Pressing it selects its capability beside the map.
 */
export const ConceptTile = forwardRef<
  HTMLButtonElement,
  {
    tile: TileLayout;
    origin: { x: number; y: number };
    mode: TileMode;
    fact: { text: string; mono: boolean } | null;
    label: string;
    state: TileState;
    tabIndex: number;
    onSelect: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
    onFocus: () => void;
    onPointerEnter: () => void;
    onPointerLeave: () => void;
  }
>(function ConceptTile({ tile, origin, mode, fact, label, state, tabIndex, onSelect, onKeyDown, onFocus, onPointerEnter, onPointerLeave }, ref) {
  const capability = tile.role === "capability";
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={tabIndex}
      data-testid={capability ? "project-detail-capability-cell" : "project-detail-element-tile"}
      data-cell-id={tile.conceptId}
      data-recent={state.recent ? "true" : undefined}
      data-stale={state.stale ? "true" : undefined}
      data-linked={state.linked ? "true" : undefined}
      aria-label={label}
      aria-pressed={state.pressed}
      title={fact ? `${tile.title}\n${fact.text}` : tile.title}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      style={{ left: tile.box.x - origin.x, top: tile.box.y - origin.y, width: tile.box.width, height: tile.box.height }}
      className={cn(
        "absolute flex flex-col items-stretch justify-center gap-1 overflow-hidden rounded-micro border px-2.5 text-left",
        "transition-[background-color,border-color] duration-[var(--motion-base)]",
        "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
        state.pressed
          ? "border-[color:var(--map-edge-selected)] bg-[color:var(--color-overlay-3)]"
          : state.linked
            ? "border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-3)]"
            : "border-transparent bg-[color:var(--color-elevated)] hover:border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-3)]",
        mode === "chips" && "py-0",
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5 text-body leading-body">
        {/* An element's place under its capability says its kind; its glyph comes only to wear the recent ring. */}
        {capability || state.recent ? (
          <RecentRing on={state.recent}>
            <OntologyMapKindGlyph kind={tile.role} size={capability ? 12 : 10} tone={state.recent ? "recent" : undefined} />
          </RecentRing>
        ) : null}
        <span
          className={cn(
            "min-w-0 truncate",
            capability ? "font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-secondary)]",
          )}
        >
          {tile.title}
        </span>
      </span>
      {mode === "tiles" && fact ? (
        <span
          aria-hidden
          data-testid="project-detail-tile-fact"
          className={cn(
            "min-w-0 truncate text-label leading-label",
            // A path is cut at its start, so the file name stays.
            fact.mono && "font-mono [direction:rtl]",
            "text-[color:var(--color-text-tertiary)]",
          )}
        >
          {fact.mono ? <bdi dir="ltr">{fact.text}</bdi> : fact.text}
        </span>
      ) : null}
      {state.stale ? <StaleFold testId="project-detail-capability-fold" className="motion-stagger-fade absolute top-0 right-0" /> : null}
    </button>
  );
});
