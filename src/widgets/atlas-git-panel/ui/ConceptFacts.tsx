import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { controlClass } from "@/shared/ui/control-class";
import { EGO_BEARINGS, type ConceptEgo, type EgoBearing } from "../model/build-concept-ego";
import type { CopyTranslate } from "../lib/translator";

const BEARING_KEY: Readonly<Record<EgoBearing, string>> = {
  belongsTo: "bearingBelongsTo",
  contains: "bearingContains",
  dependsOn: "bearingDependsOn",
  usedBy: "bearingUsedBy",
};

const TERM = "flex min-h-7 items-center text-label leading-label text-[color:var(--color-text-tertiary)]";
const VALUE =
  "flex min-h-7 min-w-0 flex-wrap items-center gap-x-3.5 gap-y-0.5 text-body leading-body text-[color:var(--color-text-secondary)]";

/**
 * The chosen concept's facts as one plain list: where it belongs, its named neighbours (each a
 * press to that concept), and the name an agent is told. Only rows that hold a value are drawn.
 */
export function ConceptFacts({
  ego,
  t,
  onSelect,
}: {
  ego: ConceptEgo | null;
  t: CopyTranslate;
  onSelect?: (nodeId: string) => void;
}) {
  if (!ego) return null;
  // The domain row appears only when the domain is not already a named Belongs-to neighbour.
  const domainIsNeighbour =
    ego.domainLabel !== null && ego.neighbors.belongsTo.some((neighbor) => neighbor.label === ego.domainLabel);
  const showDomain = ego.kind !== "domain" && ego.kind !== "project" && !domainIsNeighbour && ego.domainLabel;
  // The agent slug falls back to the document slug; when they agree, the agent row carries both.
  const showDoc = ego.docSlug && ego.docSlug !== ego.agentSlug;

  return (
    <div data-testid="atlas-git-concept-facts" className="flex flex-col">
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5">
        {showDomain ? (
          <>
            <dt className={TERM}>{t("egoDomain")}</dt>
            <dd className={VALUE}>{ego.domainLabel}</dd>
          </>
        ) : null}
        {ego.projectLabels.length > 0 ? (
          <>
            <dt className={TERM}>{t("egoProject")}</dt>
            <dd className={VALUE}>{ego.projectLabels.join(", ")}</dd>
          </>
        ) : null}
        {EGO_BEARINGS.filter((bearing) => ego.neighbors[bearing].length > 0).map((bearing) => (
          <div key={bearing} className="contents">
            <dt className={TERM}>{t(BEARING_KEY[bearing])}</dt>
            <dd className={VALUE}>
              {ego.neighbors[bearing].map((neighbor) => (
                <button
                  key={neighbor.id}
                  type="button"
                  data-testid="atlas-git-ego-neighbor"
                  onClick={onSelect ? () => onSelect(neighbor.id) : undefined}
                  disabled={!onSelect}
                  className={controlClass({
                    hoverInk: "strong",
                    shape: "link",
                    tone: "secondary",
                    className: "min-w-0 gap-1.5 disabled:cursor-default",
                  })}
                >
                  <OntologyMapKindGlyph kind={neighbor.kind} size={11} />
                  <span className="truncate">{neighbor.label}</span>
                </button>
              ))}
            </dd>
          </div>
        ))}
        {showDoc ? (
          <>
            <dt className={TERM}>{t("egoDoc")}</dt>
            <dd className={VALUE}>
              <code className="truncate font-mono text-label" title={ego.docSlug ?? undefined}>
                {ego.docSlug}
              </code>
            </dd>
          </>
        ) : null}
        {ego.agentSlug ? (
          <>
            <dt className={TERM}>{t("egoAgentReference")}</dt>
            <dd className={VALUE}>
              <code className="truncate font-mono text-label" title={ego.agentSlug}>
                {ego.agentSlug}
              </code>
            </dd>
          </>
        ) : null}
      </dl>
      {ego.total === 0 ? (
        <p className="pt-1 text-body leading-body text-[color:var(--color-text-tertiary)]">{t("egoEmpty")}</p>
      ) : null}
    </div>
  );
}
