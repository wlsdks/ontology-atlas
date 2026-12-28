import { useMemo } from "react";
import { useTranslations } from "use-intl";
import type { NeuralLabels } from "@/widgets/ontology-map";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { dueOf, markedOf, useToReviewCounts, useUntoldPhrase, type MapEvidence, type MapEvidenceAvailability } from "@/features/vault-ontology";
import { ArcSwatch, KindDot } from "./map-legend-swatches";
import { drawsAmber, markedCounts } from "./marked-evidence";


/**
 * Neural's key: capability, element and to-review cells, and with a focus the two arc inks. What is
 * to review is counted only once evidence and the review queue were read, with the toolbar's whole when
 * the map marks a part of it; until the queue answers, amber the map draws is named without a count.
 * With no evidence one quiet key says why nothing is amber. A list
 * for the bottom-left legend surface, marked `data-map-fit-obstacle="bottom"`, so the 3D fit stays
 * above it.
 */
export function TopologyNeuralLegend({
  evidence,
  nodes,
  concepts,
  focused,
  indirect = false,
}: {
  evidence: MapEvidence;
  nodes: readonly { id: string; kind: string }[];
  /** Every concept of the folder, which the toolbar counts what to review from. */
  concepts: readonly KnowledgeGraphNode[] | null | undefined;
  focused: boolean;
  indirect?: boolean;
}) {
  const t = useTranslations("topology.light3d");
  const tHex = useTranslations("topology.hexBoard");
  const tDial = useTranslations("mapDial");
  const tKinds = useTranslations("kinds");
  const measured = evidence.availability === "measured";
  const counts = useToReviewCounts(concepts, evidence);
  const untoldPhrase = useUntoldPhrase();
  // The figure is the toolbar's; what a person keeps to decide wears the same amber and is counted in Needs you.
  const due = dueOf(counts);
  const whole = due.size;
  const isMarked = markedOf(counts).size > 0;
  const untold = counts === null || counts.kind === "none" ? 0 : counts.untold;
  const { marked: stale } = markedCounts(evidence, due, nodes, true);
  const note: Record<Exclude<MapEvidenceAvailability, "measured">, string> = {
    reading: tHex("evidenceReading"),
    "app-only": t("evidenceNeedsFolder"),
    unreadable: tHex("evidenceUnreadable"),
    "no-paths": t("evidenceNoPaths"),
  };

  // A key that arrives fades in at the row's end; none before it moves.
  const key = "motion-swap-in flex items-center gap-1.5 whitespace-nowrap";
  return (
    <div
      data-testid="topology-neural-legend"
      data-map-fit-obstacle="bottom"
      data-evidence-availability={evidence.availability}
      data-evidence-stale={counts ? stale : undefined}
      role="group"
      aria-label={t("legendLabel")}
      className="flex min-w-0"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-1.5 py-1.5 text-[color:var(--map-panel-text-secondary)]">
        <span data-legend-key className={key}>
          <KindDot radius={4} ink="var(--map-graph-name-strong)" />
          {tKinds("capability")}
        </span>
        <span data-legend-key className={key}>
          <KindDot radius={2.2} ink="var(--map-graph-name-strong)" />
          {tKinds("element")}
        </span>
        {(counts ? isMarked || (measured && untold === 0) : drawsAmber(evidence, nodes, true)) ? (
          <span data-legend-key data-testid="topology-neural-legend-stale" className={key}>
            <KindDot radius={3} ink="var(--color-status-warning)" />
            {counts === null || (isMarked && whole === 0) ? tDial("keyStale") : whole > stale ? tDial("stalePart", { count: stale, total: whole }) : tDial("stale", { count: stale })}
          </span>
        ) : null}
        {untold > 0 ? (
          <span data-legend-key data-testid="topology-neural-legend-untold" className={key}>{untoldPhrase(untold)}</span>
        ) : null}
        {focused ? (
          <>
            <span data-legend-key className={key}>
              <ArcSwatch ink="var(--map-graph-arc)" />
              {tDial("keyNeeds")}
            </span>
            <span data-legend-key className={key}>
              <ArcSwatch ink="var(--map-graph-reach)" />
              {tDial("keyNeededBy")}
            </span>
            {indirect ? (
              <span data-legend-key data-testid="topology-neural-legend-indirect" className={key}>
                <ArcSwatch ink="var(--map-graph-reach)" strength="var(--map-neural-impact-mid)" />
                {tDial("keyNeededByIndirectly")}
              </span>
            ) : null}
          </>
        ) : null}
        {evidence.availability === "measured" ? null : (
          <span data-legend-key data-testid="topology-neural-legend-note" className={`${key} text-[color:var(--map-panel-text-tertiary)]`}>
            {note[evidence.availability]}
          </span>
        )}
      </div>
    </div>
  );
}

export function useNeuralLabels(): NeuralLabels {
  const t = useTranslations("topology.light3d");
  const tHex = useTranslations("topology.hexBoard");
  const tDial = useTranslations("mapDial");
  return useMemo(
    () => ({
      domainMeta: ({ capabilities, elements, stale }) => {
        const meta = tHex("domainMeta", { capabilities, elements });
        return stale > 0 ? `${meta} · ${tDial("stale", { count: stale })}` : meta;
      },
      focusFacts: ({ stale, needs, usedBy, impact }) => {
        const direct = t("focusFacts", { needs, users: usedBy });
        const facts = impact === undefined ? direct : `${direct} · ${t("focusImpact", { count: impact })}`;
        return stale ? `${tHex("tooltipStale")} · ${facts}` : facts;
      },
    }),
    [t, tHex, tDial],
  );
}
