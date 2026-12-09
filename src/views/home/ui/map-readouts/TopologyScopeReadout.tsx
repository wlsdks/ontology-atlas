import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { cn } from "@/shared/lib/cn";
import { useHeldFlag } from "../../model/map-readouts/use-held-flag";
import { FLAT_LINE_BITS } from "@/widgets/ontology-map";
import type { MapEvidence } from "@/features/vault-ontology";

export function TopologyScopeReadout({ total, members, synthetic }: {
  total: number | null;
  members: number | null;
  synthetic: boolean;
}) {
  const t = useTranslations("firstRunStarter.readout");
  if (total === null || total <= 0 || (!synthetic && (members === null || members <= 0 || members > total))) return null;
  return (
    <div
      data-testid="topology-scope-readout"
      data-total-concepts={total}
      data-scope-concepts={synthetic ? total : members}
      data-synthetic={synthetic ? "true" : "false"}
      data-scope-line=""
      className="pointer-events-none whitespace-nowrap text-label tabular-nums text-[color:var(--color-text-tertiary)]"
    >
      {synthetic ? t("synthetic", { count: total }) : members === total
        ? t("scopeFull", { count: total }) : t("scopePartial", { shown: members!, total })}
    </div>
  );
}

type KeyShape = "capability" | "element" | "stale" | "rest" | "needs" | "neededBy" | "relates" | "broader";

function KeySample({ shape }: { shape: KeyShape }) {
  const ink = shape === "neededBy" ? "var(--map-graph-reach)" : shape === "stale" ? "var(--color-status-warning)" : shape === "capability" || shape === "element" ? "currentColor" : "var(--map-graph-arc)";
  return (
    <svg aria-hidden width="20" height="10" viewBox="0 0 20 10" className="shrink-0 overflow-visible">
      {shape === "capability" || shape === "stale" ? <circle cx="10" cy="5" r="3.6" fill="none" stroke={ink} strokeWidth="1.4" /> : null}
      {/* A capability draws as a ring round a core, as its disc does on the map. */}
      {shape === "capability" ? <circle cx="10" cy="5" r="1.8" fill={ink} /> : null}
      {shape === "element" ? <circle cx="10" cy="5" r="1.8" fill={ink} /> : null}
      {shape === "rest" ? <path d="M1 5 H18 M15 2.5 L18 5 L15 7.5" fill="none" stroke={ink} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" /> : null}
      {shape === "needs" || shape === "neededBy" ? <path d="M1 3.3 L19 4.8 L19 5.2 L1 6.7 Z" fill={ink} /> : null}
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

/** Longer than the arcs' gap between two arrival passes (up to about 100 ms), shorter than a glance. */
const REST_KEY_HOLD_MS = 250;

const SELECTION_SHAPES = [
  ["needs", "keyNeeds"],
  ["neededBy", "keyNeededBy"],
  ["relates", "keyRelates"],
  ["broader", "keyBroader"],
] as const;

const DOMAIN_SELECTION_SHAPES = [
  ["needs", "keyDomainNeeds"],
  ["neededBy", "keyDomainNeededBy"],
] as const;

/**
 * The marks on screen now, each beside a drawn sample: at rest the capability disc and the
 * domain arcs, under a selection the kinds of line it draws. `lineKinds` holds `FLAT_LINE_BITS`;
 * null before the map has drawn, when the resting arcs are what it will show.
 */
export function TopologyFlatKey({ evidence, selected, lineKinds }: { evidence: MapEvidence; selected: boolean; lineKinds: number | null }) {
  const t = useTranslations("mapDial");
  const stale = [...evidence.states.values()].some((state) => state === "stale");
  const bits = lineKinds ?? FLAT_LINE_BITS.rest;
  const betweenDomains = (bits & FLAT_LINE_BITS.domains) !== 0;
  const lines = (betweenDomains ? DOMAIN_SELECTION_SHAPES : SELECTION_SHAPES).filter(([shape]) => (bits & FLAT_LINE_BITS[shape]) !== 0);
  // The resting arcs drop for a few frames between arrival passes; their key waits that out.
  const restArcs = useHeldFlag((bits & FLAT_LINE_BITS.rest) !== 0, REST_KEY_HOLD_MS, selected);
  // A key that arrives fades in at the row's end; none before it moves.
  const key = "motion-swap-in inline-flex items-center gap-1.5";
  return (
    // A list inside the legend surface; it wraps rather than run under the camera group.
    <div data-testid="topology-flat-key" data-line-kinds={bits} className="flex min-w-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-1.5 py-1.5">
      <span data-legend-key className={key}><KeySample shape="capability" />{t("keyCapability")}</span>
      <span data-legend-key className={key}><KeySample shape="element" />{t("keyElement")}</span>
      {restArcs ? <span data-legend-key className={key}><KeySample shape="rest" />{t("keyDependency")}</span> : null}
      {lines.map(([shape, labelKey]) => (
        <span key={shape} data-legend-key data-key-shape={shape} className={key}><KeySample shape={shape} />{t(labelKey)}</span>
      ))}
      <StaleKeySlot reading={evidence.availability === "reading"} stale={stale} label={t("keyStale")} />
      {selected && lines.length === 0 ? <span data-legend-key>{t("keySelection")}</span> : null}
      </div>
    </div>
  );
}
