import { useTranslations } from "use-intl";
import { X } from "lucide-react";
import { Link } from "@/shared/ui/routing/link";
import { docsVaultAddress } from "@/entities/docs-vault";
import { topologyFocusAddress } from "@/entities/project";
import { OntologyMapKindGlyph, buttonVariants } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { cn } from "@/shared/lib/cn";
import type { CompositionCell } from "../../model/composition-layout";
import { DRIFT_WINDOW_DAYS, type DriftMarks } from "../../model/drift-track";
import { DriftTrack } from "./DriftTrack";

/**
 * One selected capability in the right column's top seat: its domain, its drift on the same axis
 * as the list below, its code path, its elements, and the two doors out. Never a modal.
 */
export function CapabilityInspector({
  cell,
  domainTitle,
  drift,
  recent,
  path,
  recentElementIds,
  highlightedElementId,
  onHighlightElement,
  onClose,
}: {
  cell: CompositionCell;
  domainTitle: string;
  drift: DriftMarks | null;
  recent: boolean;
  path: string | null;
  recentElementIds: ReadonlySet<string>;
  highlightedElementId: string | null;
  onHighlightElement: (elementId: string | null) => void;
  onClose: () => void;
}) {
  const t = useTranslations("projectPages.detail");
  const tAge = useTranslations("editProvenance.age");
  const ago = (days: number) => (days === 0 ? t("changedToday") : days === 1 ? tAge("yesterday") : tAge("daysAgo", { count: days }));
  const loose = cell.capabilityId === null;
  return (
    <section
      data-testid="project-detail-inspector"
      aria-labelledby="project-detail-inspector-title"
      className="rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-panel)] p-[var(--card-pad)]"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
          <OntologyMapKindGlyph kind="domain" size={12} />
          <span className="truncate">{domainTitle}</span>
        </span>
        <span className="flex-1" />
        <button
          type="button"
          data-testid="project-detail-inspector-close"
          aria-label={t("inspectorClose")}
          onClick={onClose}
          className={controlClass({ shape: "icon", size: "md", tone: "secondary", hoverSurface: "lift", hoverInk: "strong" })}
        >
          <X size={ICON_SIZE.sm} aria-hidden />
        </button>
      </div>
      <div className="mt-0.5 flex min-w-0 items-center gap-2">
        {loose ? null : <OntologyMapKindGlyph kind="capability" size={16} tone={recent ? "recent" : undefined} />}
        <h2 id="project-detail-inspector-title" className="min-w-0 truncate text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {loose ? t("noCapability") : cell.title}
        </h2>
      </div>
      {drift && (drift.documentPercent !== null || drift.codePercent !== null) ? (
        <div data-testid="project-detail-inspector-drift" className="mt-3 [--namew:52px]">
          <div className="grid h-7 grid-cols-[var(--namew)_minmax(0,1fr)] items-center">
            <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t("inspectorWindow", { days: DRIFT_WINDOW_DAYS })}</span>
            <DriftTrack marks={drift} documentRecent={recent} />
          </div>
          <div className="flex justify-between gap-3 pl-[var(--namew)] text-caption leading-caption">
            <span className={recent ? "text-[color:var(--map-recent-change)]" : "text-[color:var(--color-text-tertiary)]"}>
              {drift.documentAgo !== null ? t("inspectorDoc", { ago: ago(drift.documentAgo) }) : null}
            </span>
            <span className="text-[color:var(--color-status-warning)]">
              {drift.codeAgo !== null ? t("inspectorCode", { ago: drift.gone ? t("driftGone") : ago(drift.codeAgo) }) : null}
            </span>
          </div>
        </div>
      ) : null}
      {path ? (
        <p title={path} className="mt-2.5 truncate font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">
          {path}
        </p>
      ) : null}
      {cell.elements.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-0.5">
          {cell.elements.map((element) => (
            <li
              key={element.id}
              data-testid="project-detail-inspector-element"
              onPointerEnter={() => onHighlightElement(element.id)}
              onPointerLeave={() => onHighlightElement(null)}
              className={cn(
                "flex h-[26px] min-w-0 items-center gap-[7px] rounded-chip px-1.5 text-body leading-body text-[color:var(--color-text-secondary)] transition-colors",
                highlightedElementId === element.id && "bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-primary)]",
              )}
            >
              <OntologyMapKindGlyph kind="element" size={11} tone={recentElementIds.has(element.id) ? "recent" : undefined} />
              <span className="min-w-0 truncate">{element.title}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        {cell.capabilityId ? (
          <Link
            {...topologyFocusAddress(cell.capabilityId)}
            data-testid="project-detail-inspector-map"
            className={cn(buttonVariants({ variant: "primary", size: "sm" }), "atlas-touch-floor")}
          >
            {t("changedViewOnMap")}
          </Link>
        ) : null}
        {cell.docSlug ? (
          <Link
            {...docsVaultAddress({ slug: cell.docSlug })}
            data-testid="project-detail-inspector-document"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "atlas-touch-floor")}
          >
            {t("toCheckActionOpenDocument")}
          </Link>
        ) : null}
      </div>
    </section>
  );
}
