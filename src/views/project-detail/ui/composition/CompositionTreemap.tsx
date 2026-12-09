import { type CSSProperties, type KeyboardEvent, type RefObject, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { cn } from "@/shared/lib/cn";
import type { BlockLayout } from "../../model/composition-layout";
import { CapabilityCell } from "./CapabilityCell";
import { FoldedSlot } from "./FoldedSlot";
import { RecentRing } from "./RecentRing";
import { StaleFold } from "./StaleFold";

/** Read by `pnpm ui:audit`: cells and blocks differ in height on purpose. */
export const UNEQUAL_BY_DESIGN = "area encodes concept count";

export interface CompositionMarks {
  /** Empty unless the walk was measured, so unknown never draws as stale. */
  staleIds: ReadonlySet<string>;
  changedIds: ReadonlySet<string>;
}

/** The drawn slot a selection lives in, and its domain (null for the folded domains). */
export interface SelectedSlot {
  slotId: string;
  domainId: string | null;
}

const slotIdsOf = (block: BlockLayout) => (block.kind === "folded-domains" ? [block.id] : block.cells.map((slot) => (slot.kind === "cell" ? slot.cell.id : slot.id)));

/**
 * The project's map in miniature: each domain a block whose area is its concept count, its
 * capabilities cells laid the same way inside it, and what is too small to draw folded into one
 * "+N". A roving tab stop walks every drawn slot in reading order; Enter selects, Escape clears.
 */
export function CompositionTreemap({
  layout,
  frameRef,
  height,
  marks,
  selectedId,
  selectedSlot,
  onSelect,
  linkedId,
  onLink,
  highlightedElementId,
}: {
  layout: readonly BlockLayout[];
  frameRef: RefObject<HTMLDivElement | null>;
  height: number;
  marks: CompositionMarks;
  selectedId: string | null;
  selectedSlot: SelectedSlot | null;
  onSelect: (slotId: string | null) => void;
  linkedId: string | null;
  onLink: (conceptId: string | null) => void;
  highlightedElementId: string | null;
}) {
  const t = useTranslations("projectPages.detail");
  const cellOrder = layout.flatMap(slotIdsOf);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const [focusId, setFocusId] = useState<string | null>(null);
  // A slot that left the layout (a resize folded it) hands the stop on, so the map keeps one.
  const tabStop = [focusId, selectedSlot?.slotId].find((id) => id != null && cellOrder.includes(id)) ?? cellOrder[0] ?? null;
  const selectedSlotId = selectedSlot?.slotId ?? null;
  const register = (id: string) => (node: HTMLButtonElement | null) => {
    if (node) cellRefs.current.set(id, node);
    else cellRefs.current.delete(id);
  };

  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, slotId: string) => {
    const index = cellOrder.indexOf(slotId);
    const next =
      event.key === "ArrowRight" || event.key === "ArrowDown" ? index + 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp" ? index - 1
          : event.key === "Home" ? 0
            : event.key === "End" ? cellOrder.length - 1
              : null;
    if (event.key === "Escape" && selectedId !== null) {
      event.preventDefault();
      onSelect(null);
      return;
    }
    if (next === null || next < 0 || next >= cellOrder.length) return;
    event.preventDefault();
    const target = cellOrder[next];
    setFocusId(target);
    cellRefs.current.get(target)?.focus();
  };
  const slotProps = (slotId: string) => ({
    ref: register(slotId),
    tabIndex: tabStop === slotId ? 0 : -1,
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => moveFocus(event, slotId),
    onFocus: () => setFocusId(slotId),
    onSelect: () => onSelect(selectedSlotId === slotId && selectedId === slotId ? null : slotId),
  });

  return (
    <div
      ref={frameRef}
      data-testid="project-detail-treemap"
      data-ui-audit-unequal={UNEQUAL_BY_DESIGN}
      className="relative min-w-0"
      style={{ height }}
    >
      {layout.map((block, order) => {
        const arrival = { "--motion-stagger-index": order } as CSSProperties;
        if (block.kind === "folded-domains") {
          return (
            <FoldedSlot
              key={block.id}
              {...slotProps(block.id)}
              variant="domains"
              count={block.domains.length}
              names={block.domains.map((domain) => domain.title)}
              box={block.box}
              origin={{ x: 0, y: 0 }}
              selected={selectedSlotId === block.id}
              dimmed={selectedSlotId !== null && selectedSlotId !== block.id}
            />
          );
        }
        const recentCount = block.domain.capabilities.filter((capability) => marks.changedIds.has(capability.id)).length;
        const staleCount = block.domain.capabilities.filter((capability) => marks.staleIds.has(capability.id)).length;
        const steppedBack = selectedSlot != null && selectedSlot.domainId !== block.domain.id;
        return (
          <section
            key={block.domain.id}
            data-testid="project-detail-domain-block"
            data-domain-id={block.domain.id}
            data-ui-audit-unequal={UNEQUAL_BY_DESIGN}
            aria-label={t("domainBlockLabel", { name: block.domain.title, count: block.value })}
            className={cn(
              "motion-stagger-in absolute overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] [--overlay-enter-translate:--spacing(1)] [animation-timing-function:var(--motion-ease-place)]",
              // Backwards only: a filled end state would hold opacity at 1 over the stepped-back dim.
              "[animation-fill-mode:backwards]",
              "transition-opacity duration-[var(--motion-base)]",
              steppedBack && "opacity-60",
            )}
            style={{ left: block.box.x, top: block.box.y, width: block.box.width, height: block.box.height, ...arrival }}
          >
            <header className="absolute inset-x-0 top-0 flex h-8 min-w-0 items-center gap-[7px] px-2.5 text-body leading-body">
              <RecentRing on={marks.changedIds.has(block.domain.id)}>
                <OntologyMapKindGlyph kind="domain" size={14} tone={marks.changedIds.has(block.domain.id) ? "recent" : undefined} />
              </RecentRing>
              <h3 title={block.domain.definition ?? block.domain.title} className="min-w-0 truncate font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                {block.domain.title}
              </h3>
              <span data-testid="project-detail-domain-total" className="shrink-0 font-mono text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
                {block.value}
              </span>
              <span className="flex-1" />
              {recentCount > 0 ? (
                <span data-testid="project-detail-domain-recent" className="inline-flex shrink-0 items-center gap-1 font-mono text-label leading-label tabular-nums text-[color:var(--map-recent-change)]">
                  <OntologyMapKindGlyph kind="capability" size={10} tone="recent" />
                  <span className="sr-only">{t("markRecent")}</span>
                  {recentCount}
                </span>
              ) : null}
              {staleCount > 0 ? (
                <span data-testid="project-detail-domain-stale" className="motion-stagger-fade inline-flex shrink-0 items-center gap-[5px] font-mono text-label leading-label tabular-nums text-[color:var(--color-status-warning)]">
                  <StaleFold />
                  <span className="sr-only">{t("domainStaleWords", { count: staleCount })}</span>
                  <span aria-hidden>{staleCount}</span>
                </span>
              ) : null}
            </header>
            {block.cells.map((slot) => {
              if (slot.kind === "folded") {
                return (
                  <FoldedSlot
                    key={slot.id}
                    {...slotProps(slot.id)}
                    variant="cells"
                    count={slot.cells.length}
                    names={slot.cells.map((hidden) => hidden.title)}
                    box={slot.box}
                    origin={block.box}
                    selected={selectedSlotId === slot.id}
                    dimmed={selectedSlotId !== null && selectedSlotId !== slot.id}
                  />
                );
              }
              const { cell } = slot;
              const conceptId = cell.capabilityId;
              const { ref, tabIndex, onKeyDown, onFocus, onSelect: select } = slotProps(cell.id);
              return (
                <CapabilityCell
                  key={cell.id}
                  ref={ref}
                  layout={slot}
                  origin={block.box}
                  tabIndex={tabIndex}
                  state={{
                    recent: conceptId !== null && marks.changedIds.has(conceptId),
                    stale: conceptId !== null && marks.staleIds.has(conceptId),
                    selected: selectedSlotId === cell.id,
                    dimmed: selectedSlotId !== null && selectedSlotId !== cell.id,
                    linked: linkedId !== null && (linkedId === conceptId || cell.elements.some((element) => element.id === linkedId)),
                    recentElementIds: marks.changedIds,
                    highlightedElementId: selectedSlotId === cell.id ? highlightedElementId : null,
                  }}
                  onSelect={select}
                  onKeyDown={onKeyDown}
                  onFocus={onFocus}
                  onPointerEnter={() => onLink(conceptId)}
                  onPointerLeave={() => onLink(null)}
                />
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
