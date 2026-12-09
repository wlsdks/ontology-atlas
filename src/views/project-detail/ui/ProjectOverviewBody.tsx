import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import type { VaultDoc } from "@/entities/docs-vault";
import type { MapEvidenceAvailability } from "@/features/vault-ontology";
import { useMediaQuery } from "@/shared/lib/use-media-query";
import { EXIT_TRANSITION, MOTION } from "@/shared/motion";
import { cn } from "@/shared/lib/cn";
import type { DomainCompositionRow } from "../model/domain-composition";
import type { ProjectToCheck } from "../model/project-to-check";
import type { ProjectChanged } from "../model/project-changed";
import { compositionCells } from "../model/composition-layout";
import { driftMarks, marksFromDays, type DriftMarks } from "../model/drift-track";
import { CompositionTreemap, type CompositionMarks } from "./composition/CompositionTreemap";
import { DriftList } from "./now/DriftList";
import { ChangedDots } from "./now/ChangedDots";
import { CapabilityInspector } from "./now/CapabilityInspector";

/** Window heights at which the side lists show more rows. */
const TALL_QUERY = "(min-height: 880px)";
const TALLEST_QUERY = "(min-height: 1300px)";

/** The exiting inspector stays drawn while it leaves, but takes no input. */
function LeavingInert({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return (
    <div inert={!present} className={present ? undefined : "pointer-events-none"}>
      {children}
    </div>
  );
}

function pathOf(docs: readonly VaultDoc[], docSlug: string | null): string | null {
  if (!docSlug) return null;
  const path = docs.find((doc) => doc.slug === docSlug)?.frontmatter.path;
  return typeof path === "string" && path.length > 0 ? path : null;
}

/**
 * The map in miniature beside the two time lists. Selecting a cell seats its inspector at the top
 * of the right column; hovering a row lifts its cell and hovering a cell lifts its row.
 */
export function ProjectOverviewBody({
  domains,
  marks,
  toCheck,
  availability,
  toCheckBusy,
  changed,
  windowDays,
  changedReading,
  projectName,
  docs,
  nowMs,
}: {
  domains: readonly DomainCompositionRow[];
  marks: CompositionMarks;
  toCheck: ProjectToCheck;
  availability: MapEvidenceAvailability;
  toCheckBusy: boolean;
  changed: ProjectChanged;
  windowDays: number;
  changedReading: boolean;
  projectName: string;
  docs: readonly VaultDoc[];
  nowMs: number;
}) {
  const t = useTranslations("projectPages.detail");
  const noCapabilityTitle = t("noCapability");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [highlightedElementId, setHighlightedElementId] = useState<string | null>(null);
  const tall = useMediaQuery(TALL_QUERY);
  const tallest = useMediaQuery(TALLEST_QUERY);
  const driftSlots = tallest ? 9 : tall ? 6 : 3;
  const changedSlots = tall ? 8 : 4;

  const selectedDomain = selectedId ? domains.find((domain) => compositionCells(domain, noCapabilityTitle).some((cell) => cell.id === selectedId)) : undefined;
  const selectedCell = selectedDomain ? compositionCells(selectedDomain, noCapabilityTitle).find((cell) => cell.id === selectedId) : undefined;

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
    <DriftList
      projectName={projectName}
      toCheck={toCheck}
      availability={availability}
      busy={toCheckBusy}
      slots={driftSlots}
      nowMs={nowMs}
      linkedId={linkedId}
      onLink={setLinkedId}
    />
  );

  return (
    <div
      data-testid="project-detail-body"
      className="mt-4 grid min-w-0 grid-cols-1 gap-7 [--namew:128px] @[71rem]/project-page:grid-cols-[minmax(0,1fr)_var(--side-width)] @[71rem]/project-page:gap-6 @[71rem]/project-page:[--namew:152px] [--side-width:344px] min-[2000px]:[--namew:176px] min-[2000px]:[--side-width:400px]"
    >
      <section aria-labelledby="project-detail-composition-title" data-testid="project-detail-composition" className="min-w-0">
        <h2 id="project-detail-composition-title" className="sr-only">
          {t("compositionHeading")}
        </h2>
        <CompositionTreemap
          domains={domains}
          marks={marks}
          selectedId={selectedId}
          onSelect={(id) => {
            setSelectedId(id);
            setHighlightedElementId(null);
          }}
          linkedId={linkedId}
          onLink={setLinkedId}
          highlightedElementId={highlightedElementId}
        />
      </section>
      <div data-testid="project-detail-now" className="grid min-w-0 grid-cols-1 content-start gap-7 @max-[71rem]/project-page:grid-cols-2">
        <AnimatePresence initial={false} mode="popLayout">
          {selectedCell && selectedDomain ? (
            <motion.div
              key={selectedCell.id}
              className="min-w-0 @max-[71rem]/project-page:col-span-2"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: EXIT_TRANSITION }}
              transition={MOTION.base}
            >
              <LeavingInert>
                <CapabilityInspector
                  cell={selectedCell}
                  domainTitle={selectedDomain.title}
                  drift={inspectorDrift(selectedCell.capabilityId)}
                  recent={selectedCell.capabilityId !== null && marks.changedIds.has(selectedCell.capabilityId)}
                  path={pathOf(docs, selectedCell.docSlug)}
                  recentElementIds={marks.changedIds}
                  highlightedElementId={highlightedElementId}
                  onHighlightElement={setHighlightedElementId}
                  onClose={() => setSelectedId(null)}
                />
              </LeavingInert>
            </motion.div>
          ) : null}
        </AnimatePresence>
        <div className={cn("min-w-0", selectedCell && "@max-[71rem]/project-page:col-span-2")}>{driftList}</div>
        {selectedCell ? null : (
          <ChangedDots
            changed={changed}
            windowDays={windowDays}
            reading={changedReading}
            slots={changedSlots}
            linkedId={linkedId}
            onLink={setLinkedId}
          />
        )}
      </div>
    </div>
  );
}
