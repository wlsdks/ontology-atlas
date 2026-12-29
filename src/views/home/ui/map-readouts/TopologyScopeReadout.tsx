import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { cn } from "@/shared/lib/cn";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useHeldFlag } from "../../model/map-readouts/use-held-flag";
import { FLAT_LINE_BITS, type DependencyCensus } from "@/widgets/ontology-map";
import { dueOf, markedOf, useToReviewCounts, useUntoldPhrase, type MapEvidence } from "@/features/vault-ontology";
import { useAgentKeys } from "../../model/agent/agent-marks/agent-work-words";
import { ArcSwatch } from "./map-legend-swatches";
import { useDrawnDomainLines, usePublishDrawnDomainLines } from "./drawn-domain-lines";
import { drawsAmber, markedCounts } from "./marked-evidence";


/**
 * The map's scope line says one short thing: that only the widest dependency lines are drawn, or, with
 * none left out, how many dependencies the folder records. The figures behind it stand in its hint. A
 * scoped realm keeps its concept counts. `readCensus` runs only for the whole map's line, so a scope that never
 * shows the figures never rolls them up; while it has none the line waits, rather than state a zero.
 */
export function TopologyScopeReadout({ total, members, readCensus }: {
  total: number | null;
  members: number | null;
  readCensus: () => DependencyCensus | null;
}) {
  const t = useTranslations("firstRunStarter.readout");
  const lines = useDrawnDomainLines();
  if (total === null || total <= 0 || members === null || members <= 0 || members > total) return null;
  const whole = members === total;
  const census = whole ? readCensus() : null;
  if (whole && census === null) return null;
  const figures = census && census.dependencies > 0 ? { dependencies: census.dependencies, between: census.betweenDomains } : null;
  const partial = lines && lines.total > lines.shown ? lines : null;
  const wholeLine = !figures ? t("scopeNoDependencies") : partial ? t("scopeWidest", { shown: partial.shown }) : t("scopeCount", { dependencies: figures.dependencies });
  const detail = !whole || !figures ? null : partial ? t("scopeDependencies", { ...figures, shown: partial.shown, pairs: partial.total }) : t("scopeDependenciesTotals", figures);
  const line = (
    <div
      data-testid="topology-scope-readout"
      data-total-concepts={total}
      data-scope-concepts={members}
      data-dependencies={census?.dependencies}
      data-between-domains={census?.betweenDomains}
      data-scope-line=""
      tabIndex={detail ? 0 : undefined}
      className={cn("whitespace-nowrap rounded-chip text-label tabular-nums text-[color:var(--color-text-tertiary)]", detail ? "pointer-events-auto cursor-default" : "pointer-events-none")}
    >
      {whole ? wholeLine : t("scopePartial", { shown: members, total })}
    </div>
  );
  return detail ? <Tooltip content={detail}>{line}</Tooltip> : line;
}

type KeyShape = "agentNow" | "agentRead" | "agentChanged" | "hub" | "project" | "membership" | "capability" | "element" | "stale" | "uncompared" | "rest" | "needs" | "neededBy" | "indirect" | "relates" | "broader";

function KeySample({ shape }: { shape: KeyShape }) {
  const ink = shape === "neededBy" || shape === "indirect" ? "var(--map-graph-reach)" : shape === "stale" ? "var(--color-status-warning)" : shape === "hub" || shape === "project" || shape === "capability" || shape === "element" || shape === "uncompared" ? "currentColor" : shape === "rest" || shape === "membership" ? "var(--map-graph-name)" : "var(--map-graph-arc)";
  return (
    <svg aria-hidden width="20" height="10" viewBox="0 0 20 10" className="shrink-0 overflow-visible">
      {/* The map draws every kind round and tells them apart by size: the project and a domain are its largest rings. */}
      {shape === "hub" ? <><circle cx="10" cy="5" r="5.6" fill="none" stroke={ink} strokeWidth="1.4" /><circle cx="10" cy="5" r="3.4" fill={ink} /></> : null}
      {/* Beside domains of their own, projects keep the smaller core their discs have. */}
      {shape === "project" ? <><circle cx="10" cy="5" r="5.6" fill="none" stroke={ink} strokeWidth="1.4" /><circle cx="10" cy="5" r="2.6" fill={ink} /></> : null}
      {shape === "membership" ? <path d="M1 5 H19" fill="none" stroke={ink} strokeWidth="1.1" /> : null}
      {shape === "capability" || shape === "stale" ? <circle cx="10" cy="5" r="3.6" fill="none" stroke={ink} strokeWidth="1.4" /> : null}
      {/* The agent's ring round a concept, one it has read, one it changed: each as its mark is on the map. */}
      {shape === "agentNow" ? <><circle cx="10" cy="5" r="5.4" fill="none" stroke="var(--map-amber-hub)" strokeWidth="1.6" /><circle cx="10" cy="5" r="1.8" fill="var(--map-graph-name)" /></> : null}
      {shape === "agentRead" ? <><circle cx="10" cy="5" r="3.6" fill="none" stroke="var(--map-agent-read)" strokeWidth="1.4" /><circle cx="10" cy="5" r="1.8" fill="var(--map-agent-read)" /></> : null}
      {shape === "agentChanged" ? <><circle cx="10" cy="5" r="3.8" fill="none" stroke="var(--map-recent-change)" strokeWidth="2" /><circle cx="10" cy="5" r="1.6" fill="var(--map-recent-change)" /></> : null}
      {/* A capability whose code was never compared: dashed and hollow, as its disc is. */}
      {shape === "uncompared" ? <circle cx="10" cy="5" r="3.8" fill="none" stroke={ink} strokeWidth="1.3" strokeDasharray="2 2" /> : null}
      {/* A capability draws as a ring round a core, as its disc does on the map. */}
      {shape === "capability" ? <circle cx="10" cy="5" r="1.8" fill={ink} /> : null}
      {shape === "element" ? <circle cx="10" cy="5" r="1.8" fill={ink} /> : null}
      {/* A resting line is the taper a pointed domain draws, in the neutral ink. */}
      {shape === "rest" || shape === "needs" || shape === "neededBy" ? <path d="M1 3.3 L19 4.8 L19 5.2 L1 6.7 Z" fill={ink} /> : null}
      {/* An impact hop beyond the selection's own lines: the same taper, narrower and at a middle distance's strength. */}
      {shape === "indirect" ? <path d="M1 4.1 L19 4.85 L19 5.15 L1 5.9 Z" style={{ fill: ink, fillOpacity: "var(--map-graph-impact-mid)" }} /> : null}
      {shape === "relates" ? <path d="M1 5 H19" fill="none" stroke={ink} strokeWidth="1.2" strokeLinecap="round" strokeDasharray="0 4" /> : null}
      {shape === "broader" ? <path d="M1 3.7 H19 M1 6.3 H19" fill="none" stroke={ink} strokeWidth="1" /> : null}
    </svg>
  );
}

/**
 * The stale key's place in the legend. The Git walk answers after the map arrives, so while it reads
 * the place is held, empty, at the key's width, and the legend does not widen when the answer comes:
 * a stale answer fades the key into its place, any other answer folds the place away on the exit
 * curve. A folder answered at once (a remembered walk, no Git) never holds it.
 */
function StaleKeySlot({ reading, stale, label }: { reading: boolean; stale: boolean; label: string }) {
  const [held, setHeld] = useState(reading);
  if (reading && !held) setHeld(true);
  const slotRef = useRef<HTMLSpanElement | null>(null);
  const open = reading || stale;
  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;
    if (open) {
      slot.style.maxWidth = "";
      return;
    }
    // The fold runs from the width the place stands at now, read once as it starts.
    slot.style.maxWidth = `${slot.scrollWidth}px`;
    void slot.offsetWidth;
    slot.style.maxWidth = "0px";
  }, [open]);
  if (!held && !stale) return null;
  return (
    <span
      ref={slotRef}
      data-legend-slot="stale"
      data-legend-key={stale ? "" : undefined}
      aria-hidden={stale ? undefined : true}
      className={cn(
        "inline-flex overflow-hidden transition-[max-width,margin-left] duration-[var(--motion-base)] ease-[var(--motion-ease-exit)] motion-reduce:transition-none",
        // Folded, it gives back the list's gap too.
        !open && "-ml-3",
      )}
    >
      <span key={stale ? "key" : "place"} className={cn("inline-flex items-center gap-1.5 text-[color:var(--color-status-warning)]", stale ? "motion-swap-in" : "invisible")}>
        <KeySample shape="stale" />{label}
      </span>
    </span>
  );
}

/**
 * Every line the open view can draw, for the key sheet: the legend's own samples and words. The hex board draws none.
 * `projectLines` adds the line from a project to its domains, which only a folder of several projects draws.
 */
export function MapLineKey({ view, projectLines }: { view: "flat" | "neural"; projectLines: boolean }) {
  const t = useTranslations("mapDial");
  const key = "inline-flex items-center gap-1.5";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5" data-map-line-key={view}>
      {view === "neural" ? (
        <>
          <span className={key}><ArcSwatch ink="var(--map-graph-arc)" />{t("keyNeeds")}</span>
          <span className={key}><ArcSwatch ink="var(--map-graph-reach)" />{t("keyNeededBy")}</span>
          <span className={key}><ArcSwatch ink="var(--map-graph-reach)" strength="var(--map-neural-impact-mid)" />{t("keyNeededByIndirectly")}</span>
        </>
      ) : (
        <>
          <span className={key}><KeySample shape="rest" />{t("keyDomainLines")}</span>
          {projectLines ? <span className={key}><KeySample shape="membership" />{t("keyProjectLines")}</span> : null}
          {SELECTION_SHAPES.map(([shape, labelKey]) => <span key={shape} className={key}><KeySample shape={shape} />{t(labelKey)}</span>)}
        </>
      )}
    </div>
  );
}

/** Several projects of which at least one can hold a domain, so the map tells the two kinds apart. O(nodes). */
export function holdsSeveralProjects(nodes: readonly { kind: string }[]): boolean {
  return nodes.some(({ kind }) => kind === "domain") && nodes.filter(({ kind }) => kind === "project").length > 1;
}

/** Longer than the resting lines' gap between two arrival passes (up to about 100 ms), shorter than a glance. */
const REST_KEY_HOLD_MS = 250;

const SELECTION_SHAPES = [
  ["needs", "keyNeeds"],
  ["neededBy", "keyNeededBy"],
  ["indirect", "keyNeededByIndirectly"],
  ["relates", "keyRelates"],
  ["broader", "keyBroader"],
] as const;

const DOMAIN_SELECTION_SHAPES = [
  ["needs", "keyDomainNeeds"],
  ["neededBy", "keyDomainNeededBy"],
] as const;

/**
 * The marks on screen now, each beside a drawn sample: at rest every kind of concept and the
 * domain lines, under a selection the kinds of line it draws. `lineKinds` holds `FLAT_LINE_BITS`;
 * null before the map has drawn, when the resting lines are what it will show. `links` is the
 * resting lines' budget, which the scope line states beside the map's other numbers.
 */
export function TopologyFlatKey({ evidence, nodes, concepts, selected, isInDomain, lineKinds, links, agentMarksFolder }: {
  evidence: MapEvidence;
  nodes: readonly { id: string; kind: string }[];
  /** Every concept of the folder, which the toolbar counts what to review from. */
  concepts: readonly KnowledgeGraphNode[] | null | undefined;
  selected: boolean;
  /** A domain is chosen: its capabilities open into the room between them, so their size says nothing. */
  isInDomain: boolean;
  lineKinds: number | null;
  links: { shown: number; total: number } | null;
  /** The folder whose agents' marks stand on the map. */
  agentMarksFolder: string | null;
}) {
  const t = useTranslations("mapDial");
  const untoldPhrase = useUntoldPhrase();
  const agentKeys = useAgentKeys(agentMarksFolder);
  usePublishDrawnDomainLines(links);
  const counts = useToReviewCounts(concepts, evidence);
  const toMark = markedOf(counts);
  const { uncompared } = markedCounts(evidence, toMark, nodes, false);
  const due = dueOf(counts);
  const unmarked = due.size - markedCounts(evidence, due, nodes, false).marked;
  const untold = counts === null || counts.kind === "none" ? 0 : counts.untold;
  const bits = lineKinds ?? FLAT_LINE_BITS.rest;
  const severalProjects = holdsSeveralProjects(nodes);
  const betweenDomains = (bits & FLAT_LINE_BITS.domains) !== 0;
  const lines = (betweenDomains ? DOMAIN_SELECTION_SHAPES : SELECTION_SHAPES).filter(([shape]) => (bits & FLAT_LINE_BITS[shape]) !== 0);
  // The resting lines drop for a few frames between arrival passes; their key waits that out.
  const restLines = useHeldFlag((bits & FLAT_LINE_BITS.rest) !== 0, REST_KEY_HOLD_MS, selected);
  // A key that arrives fades in at the row's end; none before it moves.
  // Beside an open conversation the frame can be narrower than one key, whose words then wrap in it.
  const key = "motion-swap-in inline-flex max-w-full items-center gap-1.5 whitespace-normal";
  return (
    // A list inside the legend surface; it wraps rather than run under the camera group.
    <div data-testid="topology-flat-key" data-line-kinds={bits} className="flex min-w-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-1.5 py-1.5">
      {severalProjects ? (
        <>
          <span data-legend-key data-key-shape="project" className={key}><KeySample shape="project" />{t("keyProject")}</span>
          <span data-legend-key data-key-shape="domain" className={key}><KeySample shape="hub" />{t("keyDomain")}</span>
        </>
      ) : <span data-legend-key className={key}><KeySample shape="hub" />{t("keyProjectDomain")}</span>}
      <span data-legend-key className={key}><KeySample shape="capability" />{t(isInDomain ? "keyCapabilityInDomain" : "keyCapability")}</span>
      <span data-legend-key className={key}><KeySample shape="element" />{t("keyElement")}</span>
      {restLines ? (
        <span data-legend-key data-key-shape="rest" className={key}>
          <KeySample shape="rest" />
          {t("keyDomainLines")}
        </span>
      ) : null}
      {(bits & FLAT_LINE_BITS.projects) !== 0 ? <span data-legend-key data-key-shape="membership" className={key}><KeySample shape="membership" />{t("keyProjectLines")}</span> : null}
      {lines.map(([shape, labelKey]) => (
        <span key={shape} data-legend-key data-key-shape={shape} className={key}><KeySample shape={shape} />{t(labelKey)}</span>
      ))}
      <StaleKeySlot reading={evidence.availability === "reading"} stale={counts ? toMark.size > 0 : drawsAmber(evidence, nodes, false)} label={t("keyStale")} />
      {/* What the walk's answer adds stands after the key it holds a place for, so no key moves. */}
      {unmarked > 0 ? <span data-legend-key data-key-shape="unmarked" className={key}>{t("keyUnmarked", { count: unmarked })}</span> : null}
      {uncompared ? <span data-legend-key data-key-shape="uncompared" className={key}><KeySample shape="uncompared" />{t("keyUncompared")}</span>
        : untold > 0 ? <span data-legend-key data-key-shape="untold" className={key}>{untoldPhrase(untold)}</span> : null}
      {agentKeys.map(({ shape, label }) => (
        <span key={shape} data-legend-key data-key-shape={shape} className={key}><KeySample shape={shape} />{label}</span>
      ))}
      {selected && lines.length === 0 ? <span data-legend-key>{t("keySelection")}</span> : null}
      </div>
    </div>
  );
}
