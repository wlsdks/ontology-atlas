import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useTranslations } from "use-intl";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { cn } from "@/shared/lib/cn";
import type { DomainCompositionRow } from "../../model/domain-composition";
import { layoutComposition } from "../../model/composition-layout";
import { CapabilityCell } from "./CapabilityCell";
import { StaleFold } from "./StaleFold";
import { useCompositionFrame, useNameMeasure } from "./use-composition-frame";

/** Read by `pnpm ui:audit`: cells and blocks differ in height on purpose. */
const UNEQUAL_BY_DESIGN = "area encodes concept count";

export interface CompositionMarks {
  /** Empty unless the walk was measured, so unknown never draws as stale. */
  staleIds: ReadonlySet<string>;
  changedIds: ReadonlySet<string>;
}

/**
 * The project's map in miniature: each domain a block whose area is its concept count, its
 * capabilities cells laid the same way inside it. A roving tab stop walks the cells in reading
 * order; Enter selects, Escape clears.
 */
export function CompositionTreemap({
  domains,
  marks,
  selectedId,
  onSelect,
  linkedId,
  onLink,
  highlightedElementId,
}: {
  domains: readonly DomainCompositionRow[];
  marks: CompositionMarks;
  selectedId: string | null;
  onSelect: (cellId: string | null) => void;
  linkedId: string | null;
  onLink: (conceptId: string | null) => void;
  highlightedElementId: string | null;
}) {
  const t = useTranslations("projectPages.detail");
  const frameRef = useRef<HTMLDivElement>(null);
  const frame = useCompositionFrame(frameRef);
  const measure = useNameMeasure();
  const looseTitle = t("noCapability");
  const layout = useMemo(() => layoutComposition(domains, frame, measure, looseTitle), [domains, frame, measure, looseTitle]);
  const cellOrder = useMemo(() => layout.flatMap((block) => block.cells.map((cell) => cell.cell.id)), [layout]);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const [focusId, setFocusId] = useState<string | null>(null);
  const tabStop = focusId !== null && cellOrder.includes(focusId) ? focusId : (selectedId ?? cellOrder[0] ?? null);
  const selectedDomainId = selectedId ? layout.find((block) => block.cells.some((cell) => cell.cell.id === selectedId))?.domain.id : undefined;

  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, cellId: string) => {
    const index = cellOrder.indexOf(cellId);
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

  return (
    <div
      ref={frameRef}
      data-testid="project-detail-treemap"
      data-ui-audit-unequal={UNEQUAL_BY_DESIGN}
      className="relative min-w-0"
      style={{ height: frame.height }}
    >
      {layout.map((block, order) => {
        const recentCount =
          block.domain.capabilities.filter((capability) => marks.changedIds.has(capability.id)).length + (marks.changedIds.has(block.domain.id) ? 1 : 0);
        const staleCount = block.domain.capabilities.filter((capability) => marks.staleIds.has(capability.id)).length;
        const steppedBack = selectedDomainId !== undefined && selectedDomainId !== block.domain.id;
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
            style={{ left: block.box.x, top: block.box.y, width: block.box.width, height: block.box.height, "--motion-stagger-index": order } as CSSProperties}
          >
            <header className="absolute inset-x-0 top-0 flex h-8 min-w-0 items-center gap-[7px] px-2.5 text-body leading-body">
              <OntologyMapKindGlyph kind="domain" size={14} tone={marks.changedIds.has(block.domain.id) ? "recent" : undefined} />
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
            {block.cells.map((cellLayout) => {
              const { cell } = cellLayout;
              const conceptId = cell.capabilityId;
              return (
                <CapabilityCell
                  key={cell.id}
                  ref={(node) => {
                    if (node) cellRefs.current.set(cell.id, node);
                    else cellRefs.current.delete(cell.id);
                  }}
                  layout={cellLayout}
                  origin={block.box}
                  tabIndex={tabStop === cell.id ? 0 : -1}
                  state={{
                    recent: conceptId !== null && marks.changedIds.has(conceptId),
                    stale: conceptId !== null && marks.staleIds.has(conceptId),
                    selected: selectedId === cell.id,
                    dimmed: selectedId !== null && selectedId !== cell.id,
                    linked: linkedId !== null && (linkedId === conceptId || cell.elements.some((element) => element.id === linkedId)),
                    recentElementIds: marks.changedIds,
                    highlightedElementId: selectedId === cell.id ? highlightedElementId : null,
                  }}
                  onSelect={() => onSelect(selectedId === cell.id ? null : cell.id)}
                  onKeyDown={(event) => moveFocus(event, cell.id)}
                  onFocus={() => setFocusId(cell.id)}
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
