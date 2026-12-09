import { type CSSProperties, type KeyboardEvent, type RefObject, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { cn } from "@/shared/lib/cn";
import type { CompositionLayout, DomainLayout, GroupLayout } from "../../model/composition-layout";
import type { TileFact } from "../../model/tile-facts";
import { ConceptTile } from "./ConceptTile";
import { FoldedSlot } from "./FoldedSlot";
import { RecentRing } from "./RecentRing";
import { StaleFold } from "./StaleFold";
import { useTileFactWords } from "./use-tile-fact-words";

/** Read by `pnpm ui:audit`: groups differ in height on purpose. */
export const UNEQUAL_BY_DESIGN = "a group's height is its element count";

export interface CompositionMarks {
  /** Empty unless the walk was measured, so unknown never draws as stale. */
  staleIds: ReadonlySet<string>;
  changedIds: ReadonlySet<string>;
}

/** The drawn slot a selection lives in, and its domain (null for folded domains). */
export interface SelectedSlot {
  slotId: string;
  domainId: string | null;
}

/** Every focusable slot of a block in reading order: each group's tiles, then the fold. */
function slotIdsOf(block: CompositionLayout["blocks"][number]): string[] {
  if (block.kind === "folded-domains") return [block.id];
  return block.slots.flatMap((slot) => (slot.kind === "group" ? slot.tiles.map((tile) => tile.conceptId) : [slot.id]));
}

/**
 * The project's map: each domain a column of concept tiles, a capability's tile across its group
 * with its elements under it, and what has no room folded into one "+N". A roving tab stop walks
 * every tile in reading order; Enter selects, Escape clears.
 */
export function CompositionMap({
  layout,
  frameRef,
  marks,
  facts,
  selectedId,
  selectedSlot,
  highlightedElementId,
  onSelect,
  linkedId,
  onLink,
}: {
  layout: CompositionLayout;
  frameRef: RefObject<HTMLDivElement | null>;
  marks: CompositionMarks;
  facts: ReadonlyMap<string, TileFact>;
  selectedId: string | null;
  selectedSlot: SelectedSlot | null;
  highlightedElementId: string | null;
  /** A slot id (a cell or a fold), with the element pointed at inside a cell, or null to clear. */
  onSelect: (slotId: string | null, elementId?: string | null) => void;
  linkedId: string | null;
  onLink: (conceptId: string | null) => void;
}) {
  const t = useTranslations("projectPages.detail");
  const wordsOf = useTileFactWords();
  const order = layout.blocks.flatMap(slotIdsOf);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const [focusId, setFocusId] = useState<string | null>(null);
  const selectedSlotId = selectedSlot?.slotId ?? null;
  // A slot that left the layout (a resize folded it) hands the stop on, so the map keeps one.
  const tabStop = [focusId, highlightedElementId, selectedSlotId].find((id) => id != null && order.includes(id)) ?? order[0] ?? null;
  const register = (id: string) => (node: HTMLButtonElement | null) => {
    if (node) refs.current.set(id, node);
    else refs.current.delete(id);
  };
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, slotId: string) => {
    const index = order.indexOf(slotId);
    const next =
      event.key === "ArrowRight" || event.key === "ArrowDown" ? index + 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp" ? index - 1
          : event.key === "Home" ? 0
            : event.key === "End" ? order.length - 1
              : null;
    if (event.key === "Escape" && selectedId !== null) {
      event.preventDefault();
      onSelect(null);
      return;
    }
    if (next === null || next < 0 || next >= order.length) return;
    event.preventDefault();
    setFocusId(order[next]);
    refs.current.get(order[next])?.focus();
  };
  const roving = (id: string) => ({
    ref: register(id),
    tabIndex: tabStop === id ? 0 : -1,
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => moveFocus(event, id),
    onFocus: () => setFocusId(id),
  });
  const toggle = (slotId: string, elementId: string | null = null) => {
    const same = selectedSlotId === slotId && selectedId === slotId && highlightedElementId === elementId;
    onSelect(same ? null : slotId, elementId);
  };

  const group = (block: DomainLayout, slot: GroupLayout) => {
    const { cell } = slot;
    const capabilityId = cell.capabilityId;
    const stale = capabilityId !== null && marks.staleIds.has(capabilityId);
    const selected = selectedSlotId === cell.id;
    return (
      <div
        key={cell.id}
        data-testid="project-detail-group"
        data-cell-id={cell.id}
        data-stale={stale ? "true" : undefined}
        className={cn(
          // Space alone groups a capability with its elements; its drift shows on the capability's own tile.
          "absolute transition-opacity duration-[var(--motion-base)]",
          selectedSlotId !== null && !selected && "opacity-[.42]",
        )}
        style={{ left: slot.box.x - block.box.x, top: slot.box.y - block.box.y, width: slot.box.width, height: slot.box.height }}
      >
        {slot.tiles.map((tile) => {
          const fact = facts.get(tile.conceptId);
          const words = fact ? wordsOf(fact) : null;
          const capability = tile.role === "capability";
          const recent = marks.changedIds.has(tile.conceptId);
          const tileStale = capability && stale;
          const label = [
            tile.title,
            capability ? t("cellKindCapability") : t("cellKindElement"),
            capability ? t("capabilityElementCount", { count: cell.elementCount }) : words?.text,
            recent ? t("markRecent") : null,
            tileStale ? t("markStale") : null,
          ]
            .filter(Boolean)
            .join(", ");
          const { ref, tabIndex, onKeyDown, onFocus } = roving(tile.conceptId);
          return (
            <ConceptTile
              key={tile.conceptId}
              ref={ref}
              tile={tile}
              origin={slot.box}
              mode={layout.mode}
              fact={words}
              label={label}
              state={{
                recent,
                stale: tileStale,
                pressed: selected && (capability ? highlightedElementId === null : highlightedElementId === tile.conceptId),
                linked: linkedId === tile.conceptId,
              }}
              tabIndex={tabIndex}
              onSelect={() => toggle(cell.id, capability ? null : tile.conceptId)}
              onKeyDown={onKeyDown}
              onFocus={onFocus}
              onPointerEnter={() => onLink(tile.conceptId)}
              onPointerLeave={() => onLink(null)}
            />
          );
        })}
      </div>
    );
  };

  return (
    <div
      ref={frameRef}
      data-testid="project-detail-map"
      data-tile-mode={layout.mode}
      data-ui-audit-unequal={UNEQUAL_BY_DESIGN}
      className="relative min-w-0"
      style={{ height: layout.height }}
    >
      {layout.blocks.map((block, index) => {
        const arrival = { "--motion-stagger-index": index } as CSSProperties;
        if (block.kind === "folded-domains") {
          return (
            <FoldedSlot
              key={block.id}
              {...roving(block.id)}
              onSelect={() => toggle(block.id)}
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
        return (
          <section
            key={block.domain.id}
            data-testid="project-detail-domain-block"
            data-domain-id={block.domain.id}
            data-ui-audit-unequal={UNEQUAL_BY_DESIGN}
            aria-label={t("domainBlockLabel", { name: block.domain.title, count: block.value })}
            className={cn(
              "motion-stagger-in absolute rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] [--overlay-enter-translate:--spacing(1)] [animation-timing-function:var(--motion-ease-place)]",
              // Backwards only: a filled end state would hold opacity at 1 over the stepped-back dim.
              "[animation-fill-mode:backwards]",
            )}
            style={{ left: block.box.x, top: block.box.y, width: block.box.width, height: block.box.height, ...arrival }}
          >
            <header className="absolute inset-x-2.5 top-2.5 flex h-6 min-w-0 items-center gap-2 text-body leading-body">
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
            {block.slots.length === 0 ? (
              <p className="absolute inset-x-2.5 top-10 truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{t("noCapability")}</p>
            ) : null}
            {block.slots.map((slot) =>
              slot.kind === "group" ? (
                group(block, slot)
              ) : (
                <FoldedSlot
                  key={slot.id}
                  {...roving(slot.id)}
                  onSelect={() => toggle(slot.id)}
                  variant="concepts"
                  count={slot.concepts}
                  names={slot.cells.map((hidden) => hidden.title)}
                  box={slot.box}
                  origin={block.box}
                  selected={selectedSlotId === slot.id}
                  dimmed={selectedSlotId !== null && selectedSlotId !== slot.id}
                />
              ),
            )}
          </section>
        );
      })}
    </div>
  );
}
