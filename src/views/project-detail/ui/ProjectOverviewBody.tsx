import { useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import type { VaultDoc } from "@/entities/docs-vault";
import { useVaultSessionIdentityScope } from "@/entities/vault-session";
import type { MapEvidenceAvailability } from "@/features/vault-ontology";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useScreenEscape } from "@/shared/lib/overlays/escape-layers";
import { cn } from "@/shared/lib/cn";
import type { DomainCompositionRow } from "../model/domain-composition";
import type { ProjectToCheck } from "../model/project-to-check";
import type { ProjectChanged } from "../model/project-changed";
import { compositionCells, slotOf, type CompositionLayout } from "../model/composition-layout";
import type { DomainRelations } from "../model/domain-relations";
import { overviewLayout } from "../model/overview-layout";
import { driftMarks, marksFromDays, type DriftMarks } from "../model/drift-track";
import { buildTileFacts } from "../model/tile-facts";
import { CompositionMap, type CompositionMarks } from "./composition/CompositionMap";
import { DomainRelationsBand } from "./composition/DomainRelationsBand";
import { ToCheckList } from "./now/ToCheckList";
import { ChangedList } from "./now/ChangedList";
import { CapabilityInspector } from "./now/CapabilityInspector";
import { FoldInspector, type FoldedGroup } from "./now/FoldInspector";
import { InspectorSeat } from "./now/InspectorSeat";
import { useCompositionFrame, useRemScale } from "./composition/use-composition-frame";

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
  projectSlug,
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
  projectSlug: string;
  nowMs: number;
}) {
  const t = useTranslations("projectPages.detail");
  const locale = useLocale();
  const noCapabilityTitle = t("noCapability");
  // The concept chosen here stays chosen across a visit to its document, for the app's run.
  const placeKey = `${useVaultSessionIdentityScope()}:domains:${projectSlug}`;
  const [remembered, remember] = useArrivalMemory<string | null>(`${placeKey}:selected`, null);
  const [selectedId, setSelectedId] = useState<string | null>(remembered);
  const select = (id: string | null) => {
    setSelectedId(id);
    remember(id);
  };
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [highlightedElementId, setHighlightedElementId] = useState<string | null>(null);

  const frameRef = useRef<HTMLDivElement>(null);
  const frame = useCompositionFrame(frameRef);
  const remScale = useRemScale();
  const bandShown = domains.length >= 2;
  const pairCount = relations.pairs.length;
  const { layout, bandRows, overflow } = useMemo(
    () => overviewLayout(domains, frame, bandShown ? pairCount : null, noCapabilityTitle, remScale),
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

  useScreenEscape(selectedId !== null, () => select(null));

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
      className="mt-4 grid min-w-0 grid-cols-1 gap-7 [--side-width:300px] @[50rem]/project-page:grid-cols-[minmax(0,1fr)_var(--side-width)] @[50rem]/project-page:gap-6 @[71rem]/project-page:[--side-width:344px] min-[2000px]:[--side-width:400px]"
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
              select(id);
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
          <ChangedList
            changed={changed}
            windowDays={windowDays}
            reading={changedReading}
            linkedId={linkedId}
            onLink={setLinkedId}
          />
        </div>
        <InspectorSeat subject={selectionShown ? selectedId : null} placeKey={`${placeKey}:seat`}>
          {selectedCell && selectedDomain ? (
            <CapabilityInspector
              key={selectedCell.id}
              cell={selectedCell}
              domainTitle={selectedDomain.title}
              projectSlug={projectSlug}
              drift={inspectorDrift(selectedCell.capabilityId)}
              recent={selectedCell.capabilityId !== null && marks.changedIds.has(selectedCell.capabilityId)}
              path={selectedCell.docSlug === null ? null : (pathByDocument.get(selectedCell.docSlug) ?? null)}
              recentElementIds={marks.changedIds}
              highlightedElementId={highlightedElementId}
              onHighlightElement={setHighlightedElementId}
              onClose={() => select(null)}
            />
          ) : selectedFold && selectedId ? (
            <FoldInspector
              key={selectedId}
              title={selectedFold.domains > 0 ? t("foldedDomains", { count: selectedFold.domains }) : t("foldedConcepts", { count: selectedFold.concepts })}
              crumb={selectedFold.crumb}
              groups={selectedFold.groups}
              recentIds={marks.changedIds}
              onSelectCell={(cellId) => {
                select(cellId);
                setHighlightedElementId(null);
              }}
              onClose={() => select(null)}
            />
          ) : null}
        </InspectorSeat>
      </div>
    </div>
  );
}
