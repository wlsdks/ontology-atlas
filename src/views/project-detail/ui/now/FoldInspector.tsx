import { useTranslations } from "use-intl";
import { X } from "lucide-react";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { cn } from "@/shared/lib/cn";
import type { CompositionCell } from "../../model/composition-layout";

export interface FoldedGroup {
  /** The domain the cells belong to; one group for a folded cell, one per domain for folded domains. */
  domainId: string;
  domainTitle: string;
  cells: readonly CompositionCell[];
}

/**
 * What a "+N" holds, in the right column's top seat: every capability the map had no room to draw,
 * each a press away from its own inspector. Never a modal.
 */
export function FoldInspector({
  title,
  crumb,
  groups,
  recentIds,
  onSelectCell,
  onClose,
}: {
  title: string;
  /** The domain of a folded cell; folded domains name theirs per group instead. */
  crumb: string | null;
  groups: readonly FoldedGroup[];
  recentIds: ReadonlySet<string>;
  onSelectCell: (cellId: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("projectPages.detail");
  return (
    <section
      data-testid="project-detail-fold-inspector"
      aria-labelledby="project-detail-fold-inspector-title"
      className="rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-panel)] p-[var(--card-pad)]"
    >
      <div className="flex min-w-0 items-center gap-2">
        {crumb ? (
          <span className="inline-flex min-w-0 items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
            <OntologyMapKindGlyph kind="domain" size={12} />
            <span className="truncate">{crumb}</span>
          </span>
        ) : null}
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
      <h2 id="project-detail-fold-inspector-title" className="mt-0.5 truncate text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        {title}
      </h2>
      <p className="mt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{t("foldNote")}</p>
      <div className="mt-2 flex max-h-[min(60vh,32rem)] flex-col gap-2 overflow-y-auto pb-2">
        {groups.map((group) => (
          <div key={group.domainId} className="flex min-w-0 flex-col">
            {crumb ? null : (
              <h3 className="flex min-w-0 items-center gap-1.5 px-1.5 py-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
                <OntologyMapKindGlyph kind="domain" size={11} />
                <span className="truncate">{group.domainTitle}</span>
              </h3>
            )}
            <ul className="flex flex-col gap-0.5">
              {group.cells.map((cell) => (
                <li key={cell.id}>
                  <button
                    type="button"
                    data-testid="project-detail-fold-row"
                    data-cell-id={cell.id}
                    onClick={() => onSelectCell(cell.id)}
                    className={cn(
                      "flex h-[26px] w-full min-w-0 items-center gap-[7px] rounded-chip px-1.5 text-left text-body leading-body text-[color:var(--color-text-secondary)] transition-colors",
                      "hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
                    )}
                  >
                    {cell.capabilityId ? (
                      <OntologyMapKindGlyph kind="capability" size={11} tone={recentIds.has(cell.capabilityId) ? "recent" : undefined} />
                    ) : null}
                    <span className="min-w-0 flex-1 truncate">{cell.capabilityId ? cell.title : t("noCapability")}</span>
                    <span className="shrink-0 font-mono text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">{cell.weight}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
