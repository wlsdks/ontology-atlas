import { useCallback, useId, useMemo, type ComponentProps } from "react";
import { useTranslations } from "use-intl";
import { isMapConcept, type KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { type MapNavigationSpeed } from "@/shared/lib/preferences/map-navigation-speed-preferences";
import type { HexCamera } from "@/shared/lib/navigation/last-place";
import { useHexRelief, writeHexRelief } from "@/shared/lib/preferences/map-view-preferences";
import { OntologyHexBoardMap, type HexBoardLabels, type OntologyMapEdge, type OntologyMapNode } from "@/widgets/ontology-map";
import { useToReviewCounts } from "../map-readouts/use-to-review-counts";
import { useHexPlacement } from "../../model/map-canvas/hex-board-placement-store";
import { useMapEvidenceStates, useRecheckedConcepts, type MapEvidenceAvailability } from "@/features/vault-ontology";

const HEX_SWATCH = "15,7 11.5,13 4.5,13 1,7 4.5,1 11.5,1";

export function TopologyHexBoardSurface({
  nodes,
  edges,
  insightNodes,
  vaultKey,
  selectedId,
  onSelect,
  onPaneClick,
  onDrawnCountChange,
  onArrangeFailed,
  reducedMotion,
  arrivedByMorph,
  navigationSpeed,
  fitViewToken,
  heldCamera,
  onFreeCameraMove,
}: {
  nodes: readonly OntologyMapNode[];
  edges: readonly OntologyMapEdge[];
  insightNodes: readonly KnowledgeGraphNode[] | null | undefined;
  vaultKey: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onPaneClick: () => void;
  onDrawnCountChange?: (drawn: number) => void;
  onArrangeFailed?: () => void;
  reducedMotion: boolean;
  arrivedByMorph: boolean;
  navigationSpeed: MapNavigationSpeed;
  fitViewToken: number;
  heldCamera: HexCamera | null;
  onFreeCameraMove: (view: "hex", camera: HexCamera | null, settled: boolean) => void;
}) {
  const t = useTranslations("topology.hexBoard");
  const tr = useTranslations("mapRelief");
  const relief = useHexRelief();
  const evidence = useMapEvidenceStates({ nodes: insightNodes, enabled: true });
  const measured = evidence.availability === "measured";
  const toReview = useToReviewCounts(insightNodes, evidence)?.total ?? 0;
  const { placement, onPlacement } = useHexPlacement(vaultKey);
  const staleFiles = useMemo(() => {
    const m = new Map<string, string>();
    for (const [id, path] of evidence.movedPaths) m.set(id, path.split("/").pop() ?? path);
    return m;
  }, [evidence.movedPaths]);
  const conceptCount = useMemo(
    () => (insightNodes && nodes.some((n) => n.kind === "project") ? insightNodes.filter(isMapConcept).length : null),
    [nodes, insightNodes],
  );

  const labels: HexBoardLabels = useMemo(
    () => ({
      staleOnly: (count) => t("staleOnly", { count }),
      regionsOnly: t("regionsOnly"),
      widened: t("widened"),
      tooltip: ({ name, stale, needs, users, elements, dependents }) =>
        `${name}${stale ? ` · ${t("tooltipStale")}` : ""} · ${t("tooltipFacts", { needs, users, elements })}${dependents == null ? "" : ` · ${tr("dependents", { count: dependents })}`}`,
      domainMeta: ({ capabilities, elements }) => t("domainMeta", { capabilities, elements }),
      domainStale: (count) => (count == null ? null : count > 0 ? t("domainStale", { count }) : t("domainStaleNone")),
      projectMeta: conceptCount != null ? t("projectMeta", { count: conceptCount }) : null,
      plateSub: ({ capabilities, stale }) => (stale ? t("plateSubStale", { capabilities, stale }) : t("plateSub", { capabilities })),
      relief: tr("toggle"),
      tileTrust: (trust, checkFirst) =>
        trust === "matches" ? t("trustMatches") : trust === "unchecked" ? t("trustUnchecked") : checkFirst ? t("trustCheckFirst", { rank: checkFirst }) : t("trustChanged"),
      dependents: (count) => tr("dependents", { count }),
      regionDependents: (count) => tr("regionDependents", { count }),
    }),
    [t, tr, conceptCount],
  );

  const onHexCameraMove = useCallback(
    (camera: HexCamera | null, settled: boolean) => onFreeCameraMove("hex", camera, settled),
    [onFreeCameraMove],
  );
  const capabilityIds = useMemo(() => new Set(nodes.filter((n) => n.kind === "capability").map((n) => n.id)), [nodes]);
  const isCurrentCapability = useCallback(
    (id: string) => measured && capabilityIds.has(id) && evidence.states.get(id) === "current",
    [capabilityIds, evidence.states, measured],
  );
  const rechecked = useRecheckedConcepts({ nodes: insightNodes, current: isCurrentCapability }).size;
  const note: Record<MapEvidenceAvailability, string> = {
    measured: t("evidenceCompared"),
    reading: t("evidenceReading"),
    "app-only": t("evidenceNeedsFolder"),
    unreadable: t("evidenceUnreadable"),
    "no-paths": t("evidenceNoPaths"),
  };

  const legend: ComponentProps<typeof OntologyHexBoardMap>["legend"] = ({ focused, relief: tilted, dependentsMax, tally, checkFirst, unplaced, selectedUnplaced }) => (
    <div
      data-testid="hex-board-legend"
      data-evidence-availability={evidence.availability}
      className="pointer-events-none flex max-w-full flex-col items-center gap-1 rounded-chip bg-[color:var(--chrome-surface)] px-3 py-1.5 text-label text-[color:var(--map-panel-text-secondary)]"
    >
      <div data-testid="hex-board-legend-marks" className="flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1">
        {tilted ? <span data-testid="hex-board-relief-legend">{dependentsMax > 0 ? tr("legend") : tr("legendNone")}</span> : null}
        <span data-testid="hex-board-legend-matches" className="flex items-center gap-1.5">
          <TrustSwatch fill="var(--map-hex-face)" stroke="var(--map-hex-rim)" />
          {t("legendMatches", { count: tally.matches })}
        </span>
        <span data-testid="hex-board-legend-changed" className="flex items-center gap-1.5">
          <TrustSwatch fill="var(--map-hex-face-changed)" stroke="var(--color-status-warning)" strokeWidth={1.6} />
          {toReview > tally.changed ? t("legendChangedPart", { count: tally.changed, total: toReview }) : t("legendChanged", { count: tally.changed })}
        </span>
        <span data-testid="hex-board-legend-unchecked" className="flex items-center gap-1.5">
          <TrustSwatch fill="var(--map-hex-face)" stroke="var(--map-hex-rim-unknown)" dashed />
          {t("legendUnchecked", { count: tally.unchecked })}
        </span>
        {focused ? (
          <>
            <span className="flex items-center gap-1.5">
              <svg aria-hidden width="24" height="14" viewBox="0 0 24 14">
                <line x1="2" y1="7" x2="15" y2="7" strokeWidth="2" strokeLinecap="round" style={{ stroke: "var(--map-hex-accent)" }} />
                <polygon points="14,3 22,7 14,11" style={{ fill: "var(--map-hex-accent)" }} />
              </svg>
              {t("legendNeeds")}
            </span>
            <span className="flex items-center gap-1.5">
              <svg aria-hidden width="24" height="14" viewBox="0 0 24 14">
                <line x1="2" y1="7" x2="15" y2="7" strokeWidth="2" strokeLinecap="round" style={{ stroke: "var(--map-edge-selected)" }} />
                <polygon points="14,3 22,7 14,11" style={{ fill: "var(--map-edge-selected)" }} />
              </svg>
              {t("legendUsers")}
            </span>
          </>
        ) : null}
      </div>
      {measured ? (
        <span data-testid="hex-board-check-first" className="flex items-center gap-1.5 text-center text-[color:var(--map-panel-text-primary)]">
          {checkFirst ? (
            <>
              <span
                aria-hidden
                className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-full bg-[color:var(--color-status-warning)] text-caption font-[var(--font-weight-strong)] text-[color:var(--color-canvas)]"
              >
                1
              </span>
              {t("checkFirst", { name: checkFirst })}
            </>
          ) : tally.unchecked > 0 ? (
            t("allComparedMatch")
          ) : (
            t("allMatch")
          )}
        </span>
      ) : null}
      {unplaced > 0 ? (
        <span data-testid="hex-board-unplaced" className="text-center text-[color:var(--map-panel-text-primary)]">
          {selectedUnplaced ? t("unplacedSelected", { name: selectedUnplaced }) : t("unplaced", { count: unplaced })}
        </span>
      ) : null}
      <span data-testid="hex-board-evidence-note" className="text-center text-[color:var(--map-panel-text-tertiary)]">
        {note[evidence.availability]}
      </span>
      {measured && rechecked > 0 ? (
        <span data-testid="hex-board-evidence-checked" className="text-center text-[color:var(--map-panel-text-tertiary)]">
          {t("evidenceChecked", { count: rechecked })}
        </span>
      ) : null}
    </div>
  );

  return (
    <OntologyHexBoardMap
      key={vaultKey}
      nodes={nodes}
      edges={edges}
      selectedId={selectedId}
      evidence={evidence.states}
      evidenceMeasured={measured}
      staleFiles={staleFiles}
      labels={labels}
      placement={placement}
      onPlacement={onPlacement}
      arrivalKey={vaultKey}
      onSelect={onSelect}
      onPaneClick={onPaneClick}
      onDrawnCountChange={onDrawnCountChange}
      onArrangeFailed={onArrangeFailed}
      canvasLabel={t("canvasAriaLabel")}
      listLabel={t("listLabel")}
      legend={legend}
      reducedMotion={reducedMotion}
      arrivedByMorph={arrivedByMorph}
      navigationSpeed={navigationSpeed}
      relief={relief}
      onReliefChange={writeHexRelief}
      fitViewToken={fitViewToken}
      heldCamera={heldCamera}
      onFreeCameraMove={onHexCameraMove}
    />
  );
}

/** One tile of the legend in the state it names. */
function TrustSwatch({ fill, stroke, strokeWidth = 1, dashed = false }: { fill: string; stroke: string; strokeWidth?: number; dashed?: boolean }) {
  const hatchId = useId();
  return (
    <svg aria-hidden width="16" height="14" viewBox="0 0 16 14">
      {dashed ? (
        <pattern id={hatchId} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="4" height="4" style={{ fill }} />
          <line x1="0" y1="0" x2="0" y2="4" strokeWidth="1.4" style={{ stroke: "var(--map-hex-hatch)" }} />
        </pattern>
      ) : null}
      <polygon
        points={HEX_SWATCH}
        style={{ fill: dashed ? `url(#${hatchId})` : fill, stroke }}
        strokeWidth={strokeWidth}
        strokeDasharray={dashed ? "3 2" : undefined}
      />
    </svg>
  );
}
