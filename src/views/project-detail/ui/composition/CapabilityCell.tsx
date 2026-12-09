import { forwardRef, type KeyboardEvent } from "react";
import { useTranslations } from "use-intl";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { cn } from "@/shared/lib/cn";
import type { CellLayout } from "../../model/composition-layout";
import { RecentRing } from "./RecentRing";
import { StaleFold } from "./StaleFold";

const LINE_CLAMP = ["line-clamp-1", "line-clamp-2", "line-clamp-3"] as const;

export interface CellState {
  recent: boolean;
  stale: boolean;
  selected: boolean;
  /** Something else is selected: this cell steps back. */
  dimmed: boolean;
  /** A row beside the map points at this cell. */
  linked: boolean;
  recentElementIds: ReadonlySet<string>;
  /** The inspector's pointed element, lifted inside the cell. */
  highlightedElementId: string | null;
}

/**
 * One capability drawn at its share of the domain: its name, then its elements as names or one mark
 * each, never both. A dashed teal ring round its glyph marks a recent change, and a corner fold marks
 * code that changed after its document. The full name is its tooltip whenever the cell cuts it. Pressing it selects it; the map link lives in the inspector.
 */
export const CapabilityCell = forwardRef<
  HTMLButtonElement,
  {
    layout: CellLayout;
    origin: { x: number; y: number };
    state: CellState;
    tabIndex: number;
    onSelect: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    onFocus: () => void;
  }
>(function CapabilityCell({ layout, origin, state, tabIndex, onSelect, onKeyDown, onPointerEnter, onPointerLeave, onFocus }, ref) {
  const t = useTranslations("projectPages.detail");
  const { cell, box, size, stacked, titleLines, nowrap, truncated, elements, elementsShown, moreCount } = layout;
  const loose = cell.capabilityId === null;
  const label = [
    loose ? null : cell.title,
    loose ? t("noCapability") : t("cellKindCapability"),
    t("capabilityElementCount", { count: cell.elementCount }),
    state.recent ? t("markRecent") : null,
    state.stale ? t("markStale") : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={tabIndex}
      data-testid="project-detail-capability-cell"
      data-cell-id={cell.id}
      data-recent={state.recent ? "true" : undefined}
      data-stale={state.stale ? "true" : undefined}
      data-selected={state.selected ? "true" : undefined}
      data-linked={state.linked ? "true" : undefined}
      aria-label={label}
      aria-pressed={state.selected}
      title={truncated ? cell.title : undefined}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onFocus}
      style={{ left: box.x - origin.x, top: box.y - origin.y, width: box.width, height: box.height }}
      className={cn(
        "absolute flex flex-col items-stretch overflow-hidden rounded-chip border px-2 py-[0.4375rem] text-left",
        "transition-[opacity,background-color,border-color] duration-[var(--motion-base)]",
        "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
        state.selected
          ? "border-[color:var(--map-edge-selected)] bg-[color:var(--color-overlay-2)]"
          : state.linked
            ? "border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)]"
            : "border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] hover:border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-2)]",
        state.dimmed && "opacity-[.42]",
      )}
    >
      <span className={cn("flex min-w-0", stacked ? "flex-col gap-1" : "items-start gap-1.5", size === "body" ? "text-body leading-body" : "text-label leading-label")}>
        {loose ? null : (
          <RecentRing on={state.recent} className={cn("self-start", size === "body" ? "mt-1" : "mt-[3px]")}>
            <OntologyMapKindGlyph kind="capability" size={size === "body" ? 12 : 11} tone={state.recent ? "recent" : undefined} />
          </RecentRing>
        )}
        <span
          className={cn(
            "min-w-0 break-keep hyphens-auto",
            loose ? "text-[color:var(--color-text-quaternary)]" : "text-[color:var(--color-text-primary)]",
            nowrap ? "truncate" : LINE_CLAMP[titleLines - 1],
          )}
        >
          {loose ? t("noCapability") : cell.title}
        </span>
      </span>
      {elements === "names" ? (
        <span aria-hidden className="flex min-w-0 flex-col gap-0.5 pt-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
          {cell.elements.map((element) => (
            <span
              key={element.id}
              data-element-id={element.id}
              className={cn(
                "-mx-1 flex min-w-0 items-center gap-[5px] rounded-micro px-1",
                state.highlightedElementId === element.id && "bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]",
              )}
            >
              <OntologyMapKindGlyph kind="element" size={10} tone={state.recentElementIds.has(element.id) ? "recent" : undefined} />
              <span className="min-w-0 truncate">{element.title}</span>
            </span>
          ))}
        </span>
      ) : elements === "marks" ? (
        <span aria-hidden className="flex min-w-0 flex-wrap items-center gap-[3px] pt-1.5">
          {cell.elements.slice(0, elementsShown).map((element) => (
            <span
              key={element.id}
              data-element-id={element.id}
              title={element.title}
              className={cn("inline-flex rounded-micro", state.highlightedElementId === element.id && "bg-[color:var(--color-overlay-3)]")}
            >
              <OntologyMapKindGlyph kind="element" size={9} tone={state.recentElementIds.has(element.id) ? "recent" : undefined} />
            </span>
          ))}
          {moreCount > 0 ? (
            <span className="font-mono text-caption leading-caption tabular-nums text-[color:var(--color-text-quaternary)]">
              {t("plusCount", { count: moreCount })}
            </span>
          ) : null}
        </span>
      ) : null}
      {state.stale ? <StaleFold testId="project-detail-capability-fold" className="motion-stagger-fade absolute top-0 right-0" /> : null}
    </button>
  );
});
