import { useMemo } from "react";
import { useTranslations } from "use-intl";
import type { NeuralLabels } from "@/widgets/ontology-map";
import type { MapEvidence, MapEvidenceAvailability } from "@/features/vault-ontology";
import { ArcSwatch, KindDot } from "./map-legend-swatches";

/**
 * Neural's key: capability, element and stale cells, and with a focus the two arc inks. Stale is
 * counted only once evidence was read; otherwise one quiet key says why nothing is amber. A list
 * for the bottom-left legend surface, marked `data-map-fit-obstacle="bottom"`, so the 3D fit stays
 * above it.
 */
export function TopologyNeuralLegend({
  evidence,
  nodeIds,
  focused,
  indirect = false,
  hiddenDependencies = 0,
}: {
  evidence: MapEvidence;
  nodeIds: readonly string[];
  focused: boolean;
  indirect?: boolean;
  hiddenDependencies?: number;
}) {
  const t = useTranslations("topology.light3d");
  const tTree = useTranslations("mapTree");
  const tHex = useTranslations("topology.hexBoard");
  const tDial = useTranslations("mapDial");
  const tKinds = useTranslations("kinds");
  const measured = evidence.availability === "measured";
  let stale = 0;
  for (const id of nodeIds) if (evidence.states.get(id) === "stale") stale += 1;
  const note: Record<Exclude<MapEvidenceAvailability, "measured">, string> = {
    reading: tHex("evidenceReading"),
    "app-only": tTree("evidenceNeedsFolder"),
    unreadable: tHex("evidenceUnreadable"),
    "no-paths": tTree("evidenceNoPaths"),
  };

  // A key that arrives fades in at the row's end; none before it moves.
  const key = "motion-swap-in flex items-center gap-1.5 whitespace-nowrap";
  return (
    <div
      data-testid="topology-neural-legend"
      data-map-fit-obstacle="bottom"
      data-evidence-availability={evidence.availability}
      data-evidence-stale={measured ? stale : 0}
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
        {measured ? (
          <span data-legend-key data-testid="topology-neural-legend-stale" className={key}>
            <KindDot radius={3} ink="var(--color-status-warning)" />
            {tDial("stale", { count: stale })}
          </span>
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
        {hiddenDependencies > 0 ? (
          <span
            data-legend-key
            data-testid="topology-neural-legend-hidden-dependencies"
            data-hidden-dependencies={hiddenDependencies}
            className={key}
          >
            {t("dependenciesHidden", { count: hiddenDependencies })}
          </span>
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

export function useNeuralLabels(measured: boolean): NeuralLabels {
  const t = useTranslations("topology.light3d");
  const tHex = useTranslations("topology.hexBoard");
  return useMemo(
    () => ({
      domainMeta: ({ capabilities, elements, stale }) => {
        const meta = tHex("domainMeta", { capabilities, elements });
        if (!measured) return meta;
        return `${meta} · ${stale > 0 ? tHex("domainStale", { count: stale }) : tHex("domainStaleNone")}`;
      },
      focusFacts: ({ stale, needs, usedBy, impact }) => {
        const direct = t("focusFacts", { needs, users: usedBy });
        const facts = impact === undefined ? direct : `${direct} · ${t("focusImpact", { count: impact })}`;
        return stale ? `${tHex("tooltipStale")} · ${facts}` : facts;
      },
    }),
    [measured, t, tHex],
  );
}
