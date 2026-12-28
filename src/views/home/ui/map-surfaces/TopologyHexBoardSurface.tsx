import { useCallback, useId, useMemo, type ComponentProps } from "react";
import { useTranslations } from "use-intl";
import type { DomainCensusRow, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { type MapNavigationSpeed } from "@/shared/lib/preferences/map-navigation-speed-preferences";
import type { HexCamera } from "@/shared/lib/navigation/last-place";
import { useHexRelief, writeHexRelief } from "@/shared/lib/preferences/map-view-preferences";
import { OntologyHexBoardMap, type HexBoardLabels, type OntologyMapEdge, type OntologyMapNode } from "@/widgets/ontology-map";
import { markedEvidence } from "../map-readouts/marked-evidence";
import { useHexPlacement } from "../../model/map-canvas/hex-board-placement-store";
import { markedOf, useMapEvidenceStates, useRecheckedConcepts, useToReviewCounts, type MapEvidenceAvailability } from "@/features/vault-ontology";

const HEX_SWATCH = "15,7 11.5,13 4.5,13 1,7 4.5,1 11.5,1";

export function TopologyHexBoardSurface({
  nodes,
  edges,
  insightNodes,
  census,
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
  keysBlocked,
  heldCamera,
  onFreeCameraMove,
}: {
  nodes: readonly OntologyMapNode[];
  edges: readonly OntologyMapEdge[];
  insightNodes: readonly KnowledgeGraphNode[] | null | undefined;
  /** What each project and domain holds, as the concept list counts it. */
  census: ReadonlyMap<string, DomainCensusRow> | null;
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
  keysBlocked: boolean;
  heldCamera: HexCamera | null;
  onFreeCameraMove: (view: "hex", camera: HexCamera | null, settled: boolean) => void;
}) {
  const t = useTranslations("topology.hexBoard");
  const tr = useTranslations("mapRelief");
  const tDial = useTranslations("mapDial");
  const relief = useHexRelief();
  const evidence = useMapEvidenceStates({ nodes: insightNodes, enabled: true });
  const measured = evidence.availability === "measured";
  const review = useToReviewCounts(insightNodes, evidence);
  const toReview = review?.kind === "due" ? review.total : 0;
  // The tiles mark what the toolbar counts, as Flat and Neural do; with nothing compared, the rest stays not compared.
  const marked = useMemo(() => markedEvidence(evidence, markedOf(review)), [evidence, review]);
  const { placement, onPlacement } = useHexPlacement(vaultKey);
  const staleFiles = useMemo(() => {
    const m = new Map<string, string>();
    for (const [id, path] of evidence.movedPaths) m.set(id, path.split("/").pop() ?? path);
    return m;
  }, [evidence.movedPaths]);

  const labels: HexBoardLabels = useMemo(
    () => ({
      staleOnly: t("staleOnly"),
      regionsOnly: t("regionsOnly"),
      widened: t("widened"),
      tooltip: ({ name, stale, needs, users, elements, dependents }) =>
        `${name}${stale ? ` · ${t("tooltipStale")}` : ""} · ${t("tooltipFacts", { needs, users, elements })}${dependents == null ? "" : ` · ${tr("dependents", { count: dependents })}`}`,
      domainMeta: ({ capabilities, elements }) => t("domainMeta", { capabilities, elements }),
      domainStale: (counts) =>
        counts === null ? null
          : counts.stale > 0 ? t("domainStale", { count: counts.stale })
          : counts.unchecked > 0 ? t("legendUnchecked", { count: counts.unchecked })
          : t("domainStaleNone"),
      projectMeta: (projectId) => {
        const held = census?.get(projectId);
        return held ? t("projectMeta", { count: held.total }) : null;
      },
      relief: tr("toggle"),
      tileTrust: (trust, checkFirst) =>
        trust === "matches" ? t("trustMatches") : trust === "unchecked" ? t("trustUnchecked") : checkFirst ? t("trustCheckFirst", { rank: checkFirst }) : t("trustChanged"),
      dependents: (count) => tr("dependents", { count }),
      regionDependents: (count) => tr("regionDependents", { count }),
    }),
    [t, tr, census],
  );

  const onHexCameraMove = useCallback(
    (camera: HexCamera | null, settled: boolean) => onFreeCameraMove("hex", camera, settled),
    [onFreeCameraMove],
  );
  const capabilityIds = useMemo(() => new Set(nodes.filter((n) => n.kind === "capability").map((n) => n.id)), [nodes]);
  const isCurrentCapability = useCallback(
    (id: string) => measured && capabilityIds.has(id) && marked.get(id) === "current",
    [capabilityIds, marked, measured],
  );
  const rechecked = useRecheckedConcepts({ nodes: insightNodes, current: isCurrentCapability }).size;
  const note: Record<Exclude<MapEvidenceAvailability, "measured">, string> = {
    reading: t("evidenceReading"),
    "app-only": t("evidenceNeedsFolder"),
    unreadable: t("evidenceUnreadable"),
    "no-paths": t("evidenceNoPaths"),
  };

  const legend: ComponentProps<typeof OntologyHexBoardMap>["legend"] = ({ focused, relief: tilted, dependentsMax, tally, checkFirst, unplaced, selectedUnplaced }) => {
    const allMatch = measured && tally.matches > 0 && tally.changed === 0 && tally.unchecked === 0;
    const key = "flex items-center gap-1.5";
    return (
      <div
        data-testid="hex-board-legend"
        data-evidence-availability={evidence.availability}
        className="pointer-events-none flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-chip bg-[color:var(--chrome-surface)] px-3 py-1.5 text-label text-[color:var(--map-panel-text-secondary)]"
      >
        {tally.matches > 0 ? (
          <span data-testid="hex-board-legend-matches" className={key}>
            <TrustSwatch fill="var(--map-hex-face)" stroke="var(--map-hex-rim)" />
            {allMatch ? t("allMatch") : t("legendMatches", { count: tally.matches })}
            {rechecked > 0 ? ` · ${t("legendRechecked", { count: rechecked })}` : null}
          </span>
        ) : null}
        {tally.changed > 0 || toReview > 0 ? (
          <span data-testid="hex-board-legend-changed" className={key}>
            <TrustSwatch fill="var(--map-hex-face-changed)" stroke="var(--color-status-warning)" strokeWidth={1.6} />
            {review === null ? tDial("keyStale") : toReview > tally.changed ? t("legendChangedPart", { count: tally.changed, total: toReview }) : t("legendChanged", { count: tally.changed })}
          </span>
        ) : null}
        {checkFirst ? (
          <span data-testid="hex-board-check-first" className={key}>
            <span
              aria-hidden
              className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-full bg-[color:var(--color-status-warning)] text-caption font-[var(--font-weight-strong)] text-[color:var(--color-canvas)]"
            >
              1
            </span>
            {t("checkFirst", { name: checkFirst })}
          </span>
        ) : null}
        {tally.unchecked > 0 ? (
          <span data-testid="hex-board-legend-unchecked" className={key}>
            <TrustSwatch fill="var(--map-hex-face)" stroke="var(--map-hex-rim-unknown)" dashed />
            {t("legendUnchecked", { count: tally.unchecked })}
          </span>
        ) : null}
        {evidence.availability === "measured" ? null : (
          <span data-testid="hex-board-evidence-note" className="text-[color:var(--map-panel-text-tertiary)]">{note[evidence.availability]}</span>
        )}
        {tilted ? (
          <span data-testid="hex-board-relief-legend" className={key}>
            {dependentsMax > 0 ? <HeightSwatch /> : null}
            {dependentsMax > 0 ? tr("legend") : tr("legendNone")}
          </span>
        ) : null}
        {focused ? (
          <>
            <span className={key}>
              <RouteSwatch ink="var(--map-hex-accent)" />
              {t("legendNeeds")}
            </span>
            <span className={key}>
              <RouteSwatch ink="var(--map-edge-selected)" />
              {t("legendUsers")}
            </span>
          </>
        ) : null}
        {unplaced > 0 ? (
          <span data-testid="hex-board-unplaced" className={selectedUnplaced ? "text-[color:var(--map-panel-text-primary)]" : undefined}>
            {selectedUnplaced ? t("unplacedSelected", { name: selectedUnplaced }) : t("unplaced", { count: unplaced })}
          </span>
        ) : null}
      </div>
    );
  };

  return (
    <OntologyHexBoardMap
      key={vaultKey}
      nodes={nodes}
      edges={edges}
      selectedId={selectedId}
      evidence={marked}
      evidenceMeasured={measured || marked !== evidence.states}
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
      keysBlocked={keysBlocked}
      heldCamera={heldCamera}
      onFreeCameraMove={onHexCameraMove}
    />
  );
}

/** The arrow of a route in the direction it runs, in its ink. */
function RouteSwatch({ ink }: { ink: string }) {
  return (
    <svg aria-hidden width="24" height="14" viewBox="0 0 24 14">
      <line x1="2" y1="7" x2="15" y2="7" strokeWidth="2" strokeLinecap="round" style={{ stroke: ink }} />
      <polygon points="14,3 22,7 14,11" style={{ fill: ink }} />
    </svg>
  );
}

/** The triangle a nameplate draws before the number that is its tiles' height. */
function HeightSwatch() {
  return (
    <svg aria-hidden width="12" height="14" viewBox="0 0 12 14">
      <polygon points="6,3 10.5,11 1.5,11" fill="currentColor" />
    </svg>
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
