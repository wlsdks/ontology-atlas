import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import type { VaultDoc } from "@/entities/docs-vault";
import type { MapEvidenceAvailability } from "@/features/vault-ontology";
import { useMediaQuery } from "@/shared/lib/use-media-query";
import { cn } from "@/shared/lib/cn";
import type { DomainCompositionRow } from "../model/domain-composition";
import type { ProjectToCheck } from "../model/project-to-check";
import type { ProjectChanged } from "../model/project-changed";
import { compositionCells, compositionMetrics, hiddenConcepts, layoutComposition, slotOf, type CompositionLayout } from "../model/composition-layout";
import type { DomainRelations } from "../model/domain-relations";
import { driftMarks, marksFromDays, type DriftMarks } from "../model/drift-track";
import { buildTileFacts } from "../model/tile-facts";
import { CompositionMap, type CompositionMarks } from "./composition/CompositionMap";
import { DomainRelationsBand, RELATION_PAIRS_MAX, relationsBandHeight } from "./composition/DomainRelationsBand";
import { ToCheckList } from "./now/ToCheckList";
import { ChangedDots } from "./now/ChangedDots";
import { CapabilityInspector } from "./now/CapabilityInspector";
import { FoldInspector, type FoldedGroup } from "./now/FoldInspector";
import { InspectorSeat } from "./now/InspectorSeat";
import { useCompositionFrame, useRemScale } from "./composition/use-composition-frame";

/** Between the map and the relations band below it, in px at a 16px root (`gap-3`). */
const BAND_GAP_PX = 12;

/** Window height at which the side list shows more rows. */
const TALL_QUERY = "(min-height: 880px)";

/**
 * The map's layout beside the relations band (`pairCount` null when no band is drawn): the band lists
 * fewer pairs, one at least, before the map folds a concept or drops to chips for it. At most
 * RELATION_PAIRS_MAX layouts.
 */
function layoutWithBand(
  domains: readonly DomainCompositionRow[],
  frame: { width: number; height: number },
  pairCount: number | null,
  looseTitle: string,
  remScale: number,
): { layout: CompositionLayout; bandRows: number } {
  const metrics = compositionMetrics(remScale);
  const layoutBeside = (rows: number) => {
    const bandRoom = pairCount === null ? 0 : relationsBandHeight(rows, remScale) + BAND_GAP_PX * remScale;
    return layoutComposition(domains, { width: frame.width, height: Math.max(metrics.rowFloor, frame.height - bandRoom) }, looseTitle, metrics);
  };
  const pairs = pairCount ?? 0;
  const fewest = Math.min(1, pairs);
  const tightest = layoutBeside(fewest);
  for (let rows = Math.min(RELATION_PAIRS_MAX, pairs); rows > fewest; rows -= 1) {
    const beside = layoutBeside(rows);
    if (hiddenConcepts(beside) <= hiddenConcepts(tightest) && beside.mode === tightest.mode) return { layout: beside, bandRows: rows };
  }
  return { layout: tightest, bandRows: fewest };
}

/** The overflow line under the map, its text step plus the gap above it, in px at a 16px root. */
const OVERFLOW_LINE_PX = 32;
/** Each pass drops at least one domain into the line; past this the last fold stays a column. */
const OVERFLOW_PASSES = 3;

/**
 * The map without a "+N domains" column: a domain no row has room for is named on one line under the
 * map instead, and the rows lay out again without it. At most OVERFLOW_PASSES layouts beside the band.
 */
function layoutWithOverflowLine(
  domains: readonly DomainCompositionRow[],
  frame: { width: number; height: number },
  pairCount: number | null,
  looseTitle: string,
  remScale: number,
): { layout: CompositionLayout; bandRows: number; overflow: DomainCompositionRow[] } {
  let shown = domains;
  const overflow: DomainCompositionRow[] = [];
  for (let pass = 1; ; pass += 1) {
    const room = overflow.length > 0 ? { width: frame.width, height: frame.height - OVERFLOW_LINE_PX * remScale } : frame;
    const result = layoutWithBand(shown, room, pairCount, looseTitle, remScale);
    const folded = result.layout.blocks.flatMap((block) => (block.kind === "folded-domains" ? block.domains : []));
    if (folded.length === 0 || pass === OVERFLOW_PASSES) return { ...result, overflow };
    const foldedIds = new Set(folded.map((domain) => domain.id));
    overflow.push(...folded);
    shown = shown.filter((domain) => !foldedIds.has(domain.id));
  }
}

/** A fold the layout draws, as the inspector lists it; null when `id` names no drawn fold. */
function foldOf(layout: CompositionLayout, id: string, looseTitle: string): { concepts: number; domains: number; crumb: string | null; groups: FoldedGroup[] } | null {
  for (const block of layout.blocks) {
    if (block.kind === "folded-domains") {
      if (block.id !== id) continue;
      const groups = block.domains.map((domain) => ({ domainId: domain.id, domainTitle: domain.title, cells: compositionCells(domain, looseTitle) }));
      return { concepts: block.concepts, domains: block.domains.length, crumb: null, groups };
    }
    const folded = block.slots.find((slot) => slot.kind === "folded" && slot.id === id);
    if (folded?.kind === "folded") {
      return { concepts: folded.concepts, domains: 0, crumb: block.domain.title, groups: [{ domainId: block.domain.id, domainTitle: block.domain.title, cells: folded.cells }] };
    }
  }
  return null;
}

/**
 * The map of concept tiles over the band of relations between domains, beside what to check and
 * what changed. Selecting a tile lays its capability's inspector over the top of the right column,
 * which stays where it stands; hovering a row lifts its tile and hovering a tile lifts its row.
 */
export function ProjectOverviewBody({
  domains,
  relations,
  marks,
  toCheck,
  availability,
  toCheckBusy,
  changed,
  windowDays,
  changedReading,
  docs,
  nowMs,
}: {
  domains: readonly DomainCompositionRow[];
  relations: DomainRelations;
  marks: CompositionMarks;
  toCheck: ProjectToCheck;
  availability: MapEvidenceAvailability;
  toCheckBusy: boolean;
  changed: ProjectChanged;
  windowDays: number;
  changedReading: boolean;
  docs: readonly VaultDoc[];
  nowMs: number;
}) {
  const t = useTranslations("projectPages.detail");
  const locale = useLocale();
  const noCapabilityTitle = t("noCapability");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [highlightedElementId, setHighlightedElementId] = useState<string | null>(null);
  const tall = useMediaQuery(TALL_QUERY);
  const changedSlots = tall ? 8 : 4;

  const frameRef = useRef<HTMLDivElement>(null);
  const frame = useCompositionFrame(frameRef);
  const remScale = useRemScale();
  const bandShown = domains.length >= 2;
  const pairCount = relations.pairs.length;
  const { layout, bandRows, overflow } = useMemo(
    () => layoutWithOverflowLine(domains, frame, bandShown ? pairCount : null, noCapabilityTitle, remScale),
    [domains, frame, bandShown, pairCount, noCapabilityTitle, remScale],
  );
  const pathByDocument = useMemo(() => {
    const paths = new Map<string, string>();
    for (const doc of docs) {
      const path = doc.frontmatter.path;
      if (typeof path === "string" && path.length > 0) paths.set(doc.slug, path);
    }
    return paths;
  }, [docs]);
  const facts = useMemo(
    () => buildTileFacts({ domains, toCheck, changed, nowMs, pathOfDocument: (slug) => (slug === null ? null : (pathByDocument.get(slug) ?? null)) }),
    [domains, toCheck, changed, nowMs, pathByDocument],
  );

  const selectedDomain = selectedId ? domains.find((domain) => compositionCells(domain, noCapabilityTitle).some((cell) => cell.id === selectedId)) : undefined;
  const selectedCell = selectedDomain ? compositionCells(selectedDomain, noCapabilityTitle).find((cell) => cell.id === selectedId) : undefined;
  const selectedFold = selectedId && !selectedCell ? foldOf(layout, selectedId, noCapabilityTitle) : null;
  const selectedSlot = selectedId ? slotOf(layout, selectedId) : null;
  const selectionShown = selectedCell !== undefined || selectedFold !== null;

  // A selection whose concept left the vault, or whose fold a resize undid, is cleared as it is seen.
  if (selectedId !== null && !selectionShown) setSelectedId(null);

  useEffect(() => {
    if (selectedId === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setSelectedId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId]);

  const inspectorDrift = (capabilityId: string | null): DriftMarks | null => {
    if (!capabilityId) return null;
    const staleRow = toCheck.rows.find((row) => row.reason === "stale" && row.nodeId === capabilityId);
    if (staleRow) return driftMarks(staleRow, nowMs);
    const recentRow = changed.rows.find((row) => row.id === capabilityId);
    return recentRow ? marksFromDays({ documentAgo: recentRow.agoDays, codeAgo: null }) : null;
  };

  const driftList = (
    <ToCheckList toCheck={toCheck} availability={availability} busy={toCheckBusy} />
  );

  return (
    <div
      data-testid="project-detail-body"
      className="mt-4 grid min-w-0 grid-cols-1 gap-7 [--namew:180px] [--side-width:300px] @[50rem]/project-page:grid-cols-[minmax(0,1fr)_var(--side-width)] @[50rem]/project-page:gap-6 @[71rem]/project-page:[--namew:208px] @[71rem]/project-page:[--side-width:344px] min-[2000px]:[--namew:240px] min-[2000px]:[--side-width:400px]"
    >
      <div className="flex min-w-0 flex-col gap-3">
        <section aria-labelledby="project-detail-composition-title" data-testid="project-detail-composition" className="min-w-0">
          <h2 id="project-detail-composition-title" className="sr-only">
            {t("compositionHeading")}
          </h2>
          <CompositionMap
            layout={layout}
            frameRef={frameRef}
            marks={marks}
            facts={facts}
            selectedId={selectedId}
            selectedSlot={selectedSlot}
            highlightedElementId={highlightedElementId}
            onSelect={(id, elementId = null) => {
              setSelectedId(id);
              setHighlightedElementId(id === null ? null : elementId);
            }}
            linkedId={linkedId}
            onLink={setLinkedId}
          />
          {overflow.length > 0 ? (
            <p data-testid="project-detail-more-domains" className="mt-3 truncate text-body leading-body text-[color:var(--color-text-tertiary)]">
              {t("moreDomains", { count: overflow.length, names: new Intl.ListFormat(locale, { type: "conjunction", style: "narrow" }).format(overflow.map((domain) => domain.title)) })}
            </p>
          ) : null}
        </section>
        {bandShown ? <DomainRelationsBand relations={relations} rows={bandRows} arrivalIndex={layout.blocks.length} /> : null}
      </div>
      {/* The inspector is laid over the column's top, so selecting a tile never moves what to check below it. */}
      <div data-testid="project-detail-now" className="relative grid min-w-0 grid-cols-1 content-start gap-7 @max-[50rem]/project-page:grid-cols-2">
        {/* Under a selection the lists step back as the map's other tiles do, so the inspector leads. */}
        <div className={cn("min-w-0 transition-opacity duration-[var(--motion-base)]", selectionShown && "opacity-[.42]")}>{driftList}</div>
        <div className={cn("min-w-0 transition-opacity duration-[var(--motion-base)]", selectionShown && "opacity-[.42]")}>
          <ChangedDots
            changed={changed}
            windowDays={windowDays}
            reading={changedReading}
            slots={changedSlots}
            linkedId={linkedId}
            onLink={setLinkedId}
          />
        </div>
        <InspectorSeat subject={selectionShown ? selectedId : null}>
          {selectedCell && selectedDomain ? (
            <CapabilityInspector
              key={selectedCell.id}
              cell={selectedCell}
              domainTitle={selectedDomain.title}
              drift={inspectorDrift(selectedCell.capabilityId)}
              recent={selectedCell.capabilityId !== null && marks.changedIds.has(selectedCell.capabilityId)}
              path={selectedCell.docSlug === null ? null : (pathByDocument.get(selectedCell.docSlug) ?? null)}
              recentElementIds={marks.changedIds}
              highlightedElementId={highlightedElementId}
              onHighlightElement={setHighlightedElementId}
              onClose={() => setSelectedId(null)}
            />
          ) : selectedFold && selectedId ? (
            <FoldInspector
              key={selectedId}
              title={selectedFold.domains > 0 ? t("foldedDomains", { count: selectedFold.domains }) : t("foldedConcepts", { count: selectedFold.concepts })}
              crumb={selectedFold.crumb}
              groups={selectedFold.groups}
              recentIds={marks.changedIds}
              onSelectCell={(cellId) => {
                setSelectedId(cellId);
                setHighlightedElementId(null);
              }}
              onClose={() => setSelectedId(null)}
            />
          ) : null}
        </InspectorSeat>
      </div>
    </div>
  );
}
