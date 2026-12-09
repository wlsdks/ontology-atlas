import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useTranslations } from "use-intl";
import { Link } from '@/shared/ui/routing/link';
import { topologyFocusAddress } from "@/entities/project";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { EXIT_TRANSITION, MOTION, STAGGER } from "@/shared/motion";
import type { DomainCompositionRow } from "../model/domain-composition";
import { balanceRowSizes, blocksPerRow, chunkBySizes } from "../model/composition-rows";
import { ConceptMark } from "./now/now-parts";

const CAPABILITIES_SHOWN = 10;
/** A block narrower than this cannot hold a capability name beside its marks. */
const BLOCK_MIN_REM = 17;
const BLOCK_GAP_REM = 0.75;
/** Element names under one capability before the rest become a count. */
const ELEMENTS_SHOWN = 6;
const STAGGERED_BLOCKS = 6;

export interface CompositionMarks {
  /** Empty unless the walk was measured, so unknown never draws as stale. */
  staleIds: ReadonlySet<string>;
  changedIds: ReadonlySet<string>;
  /** Whether the stale mark can appear at all: measured, still reading (reserved), or never. */
  staleLegend: "shown" | "reserved" | "absent";
  windowDays: number;
}

/**
 * The project's domains drawn as one proportional structure: each domain is a block whose width is
 * its share of the project's concepts, holding its capabilities as tiles that name their elements.
 * Rows are balanced from the measured width, so no block is left alone on a row.
 */
export function CompositionMosaic({
  domains,
  marks,
  overlapNote,
}: {
  domains: readonly DomainCompositionRow[];
  marks: CompositionMarks;
  overlapNote: string | null;
}) {
  const t = useTranslations("projectPages.detail");
  const reducedMotion = useReducedMotion() ?? false;
  const frameRef = useRef<HTMLDivElement>(null);
  const perRow = useBlocksPerRow(frameRef);
  const rows = chunkBySizes(domains, balanceRowSizes(domains.length, perRow ?? domains.length));

  return (
    <div className="flex min-w-0 flex-col">
      <CompositionLegend marks={marks} />
      <div ref={frameRef} data-testid="project-detail-domains" className="mt-3 flex flex-col gap-3">
        {rows.map((row, rowIndex) => (
          <div
            key={row.map((domain) => domain.id).join("|")}
            data-testid="project-detail-domain-row"
            className="grid gap-3"
            style={{ gridTemplateColumns: row.map((domain) => `minmax(min(100%, ${BLOCK_MIN_REM}rem), ${Math.max(1, domain.total)}fr)`).join(" ") }}
          >
            {row.map((domain, index) => (
              <DomainBlock
                key={domain.id}
                domain={domain}
                marks={marks}
                order={rows.slice(0, rowIndex).reduce((sum, previous) => sum + previous.length, 0) + index}
                reducedMotion={reducedMotion}
              />
            ))}
          </div>
        ))}
      </div>
      {overlapNote ? (
        <p
          data-testid="project-detail-domain-overlap-note"
          className="mt-3 max-w-[var(--measure-prose)] break-keep text-pretty text-label leading-body text-[color:var(--color-text-tertiary)]"
        >
          {overlapNote}
        </p>
      ) : null}
      <span hidden id="project-detail-capability-opens">{t("rowOpensMap")}</span>
    </div>
  );
}

/** Null until the frame is measured; jsdom and a zero-width frame lay one block per row. */
function useBlocksPerRow(frameRef: RefObject<HTMLDivElement | null>): number | null {
  const [perRow, setPerRow] = useState<number | null>(null);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => {
      const remPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const next = blocksPerRow(frame.getBoundingClientRect().width, BLOCK_MIN_REM * remPx, BLOCK_GAP_REM * remPx);
      setPerRow((previous) => (previous === next ? previous : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frameRef]);
  return perRow;
}

const ELEMENT_CHIP_CLASS = "inline-flex max-w-full items-center rounded-micro bg-[color:var(--color-overlay-2)] px-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]";

function CompositionLegend({ marks }: { marks: CompositionMarks }) {
  const t = useTranslations("projectPages.detail");
  return (
    <p data-testid="project-detail-composition-legend" className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
      <span className="flex items-center gap-2">
        <span aria-hidden className={ELEMENT_CHIP_CLASS}>{t("compositionLegendElement")}</span>
        {t("compositionLegendShape")}
      </span>
      {marks.staleLegend === "absent" ? null : (
        <motion.span
          data-testid="project-detail-stale-legend"
          aria-hidden={marks.staleLegend === "reserved"}
          className="flex items-center gap-2"
          initial={false}
          animate={{ opacity: marks.staleLegend === "shown" ? 1 : 0 }}
          transition={MOTION.fast}
        >
          <ConceptMark tone="warning" label={t("markStale")} testId="project-detail-stale-legend-mark" />
          {t("compositionStaleLegend")}
        </motion.span>
      )}
      <span className="flex items-center gap-2">
        <ConceptMark tone="recent" label={t("markRecent")} />
        {t("compositionRecentLegend", { days: marks.windowDays })}
      </span>
    </p>
  );
}

function DomainBlock({
  domain,
  marks,
  order,
  reducedMotion,
}: {
  domain: DomainCompositionRow;
  marks: CompositionMarks;
  order: number;
  reducedMotion: boolean;
}) {
  const t = useTranslations("projectPages.detail");
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? domain.capabilities : domain.capabilities.slice(0, CAPABILITIES_SHOWN);
  const hiddenCount = domain.capabilities.length - shown.length;
  const staleCount = domain.capabilities.reduce((sum, capability) => sum + (marks.staleIds.has(capability.id) ? 1 : 0), 0);
  const recentCount = domain.capabilities.reduce((sum, capability) => sum + (marks.changedIds.has(capability.id) ? 1 : 0), 0);
  const titleId = `project-detail-domain-${domain.id.replace(/[^a-z0-9-]/gi, "-")}`;

  return (
    <motion.section
      aria-labelledby={titleId}
      data-testid="project-detail-domain-block"
      data-domain-id={domain.id}
      className="@container/domain flex min-w-0 flex-col rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-3"
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...(reducedMotion ? MOTION.fast : MOTION.base), delay: reducedMotion ? 0 : Math.min(order, STAGGERED_BLOCKS) * STAGGER }}
    >
      <header className="px-1">
        <div className="flex min-w-0 items-center gap-2">
          <OntologyMapKindGlyph kind="domain" size={ICON_SIZE.md} className="shrink-0" />
          <h3 id={titleId} title={domain.title} className="min-w-0 flex-1 truncate text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            <Link
              {...topologyFocusAddress(domain.id)}
              data-testid="project-detail-domain-map-link"
              aria-describedby="project-detail-capability-opens"
              className="rounded-micro hover:text-[color:var(--color-indigo-accent)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
            >
              {domain.title}
            </Link>
          </h3>
          <span data-testid="project-detail-domain-total" aria-hidden className="shrink-0 font-mono text-body-lg leading-body-lg tabular-nums text-[color:var(--color-text-secondary)]">
            {domain.total}
          </span>
        </div>
        <p className="mt-1 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
          <span data-testid="project-detail-domain-counts">{t("domainCounts", { capabilities: domain.capabilityCount, elements: domain.elementCount })}</span>
          <AnimatePresence initial={false}>
            {staleCount > 0 ? (
              <motion.span
                key="stale"
                data-testid="project-detail-domain-stale"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: EXIT_TRANSITION }}
                transition={MOTION.fast}
              >
                <span aria-hidden>
                  <ConceptMark tone="warning" label={t("domainMarkCount", { mark: t("markStale"), count: staleCount })} />
                </span>
                <span className="sr-only">{t("domainStaleWords", { count: staleCount })}</span>
              </motion.span>
            ) : null}
            {recentCount > 0 ? (
              <motion.span
                key="recent"
                data-testid="project-detail-domain-recent"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: EXIT_TRANSITION }}
                transition={MOTION.fast}
              >
                <ConceptMark tone="recent" label={t("domainMarkCount", { mark: t("markRecent"), count: recentCount })} />
              </motion.span>
            ) : null}
          </AnimatePresence>
        </p>
        {/* Two lines whether or not the domain has a definition, so tiles in one row start level. */}
        <p
          title={domain.definition ?? undefined}
          className="mt-1.5 line-clamp-2 min-h-[2lh] break-keep text-pretty text-body leading-body text-[color:var(--color-text-secondary)]"
        >
          {domain.definition}
        </p>
      </header>
      {domain.capabilities.length > 0 ? (
        <ul
          data-testid="project-detail-domain-capabilities"
          className="mt-3 grid grid-cols-1 gap-1 @[26rem]/domain:grid-cols-2 @[42rem]/domain:grid-cols-3"
        >
          {shown.map((capability) => (
            <CapabilityTile key={capability.id} capability={capability} stale={marks.staleIds.has(capability.id)} recent={marks.changedIds.has(capability.id)} />
          ))}
        </ul>
      ) : (
        <p className="mt-3 break-keep px-1 text-body text-[color:var(--color-text-tertiary)]">{t("domainRowCapabilitiesEmpty")}</p>
      )}
      {hiddenCount > 0 ? (
        <button
          type="button"
          data-testid="project-detail-domain-show-more"
          onClick={() => setShowAll(true)}
          className={controlClass({ shape: "link", hoverInk: "strong", className: "touch-hit-expand mt-2 self-start px-1" })}
        >
          {t("domainShowMore", { count: hiddenCount })}
        </button>
      ) : null}
    </motion.section>
  );
}

/** The capability's name covers the tile as one link; its element chips sit above it as their own. */
function CapabilityTile({
  capability,
  stale,
  recent,
}: {
  capability: DomainCompositionRow["capabilities"][number];
  stale: boolean;
  recent: boolean;
}) {
  const t = useTranslations("projectPages.detail");
  const shownElements = capability.elements.slice(0, ELEMENTS_SHOWN);
  const moreElements = capability.elementCount - shownElements.length;
  return (
    <li
      data-testid="project-detail-capability-tile"
      className="relative flex min-w-0 flex-col justify-start gap-1.5 rounded-chip bg-[color:var(--color-overlay-1)] px-2 py-2 transition-[background-color] hover:bg-[color:var(--color-overlay-2)]"
    >
      <span className="flex min-w-0 items-center gap-2">
        <OntologyMapKindGlyph kind="capability" size={ICON_SIZE.sm} className="shrink-0" />
        <Link
          {...topologyFocusAddress(capability.id)}
          data-testid="project-detail-capability-link"
          data-stale={stale ? "true" : undefined}
          data-recent={recent ? "true" : undefined}
          aria-label={[capability.title, stale ? t("compositionStaleLegend") : null, recent ? t("markRecent") : null].filter(Boolean).join(" · ")}
          aria-describedby="project-detail-capability-opens"
          title={capability.title}
          className="min-w-0 flex-1 truncate text-body leading-body text-[color:var(--color-text-primary)] after:absolute after:inset-0 after:rounded-chip focus-visible:outline-hidden focus-visible:text-[color:var(--color-indigo-accent)] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[color:var(--color-indigo-focus-ring)]"
        >
          {capability.title}
        </Link>
        <AnimatePresence initial={false}>
          {stale ? (
            <motion.span key="stale" aria-hidden data-testid="project-detail-capability-stale" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: EXIT_TRANSITION }} transition={MOTION.fast}>
              <ConceptMark tone="warning" label={t("markStale")} />
            </motion.span>
          ) : null}
          {recent ? (
            <motion.span key="recent" aria-hidden data-testid="project-detail-capability-changed" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: EXIT_TRANSITION }} transition={MOTION.fast}>
              <ConceptMark tone="recent" label={t("markRecent")} />
            </motion.span>
          ) : null}
        </AnimatePresence>
      </span>
      {capability.elementCount > 0 ? (
        <ul
          aria-label={t("capabilityElementCount", { count: capability.elementCount })}
          data-testid="project-detail-capability-elements"
          className="relative z-[1] flex min-w-0 flex-wrap gap-1 pl-[calc(var(--icon-sm)+0.5rem)]"
        >
          {shownElements.map((element) => (
            <li key={element.id} className="min-w-0 max-w-full">
              <Link
                {...topologyFocusAddress(element.id)}
                data-testid="project-detail-element-link"
                title={element.title}
                className={`${ELEMENT_CHIP_CLASS} truncate hover:bg-[color:var(--color-overlay-3)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]`}
              >
                <span className="truncate">{element.title}</span>
              </Link>
            </li>
          ))}
          {moreElements > 0 ? (
            <li className="inline-flex items-center px-0.5 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
              {t("elementsMore", { count: moreElements })}
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}
