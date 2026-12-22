import type { ReactNode } from "react";
import { MessageCircle } from "lucide-react";
import { Link } from '@/shared/ui/routing/link';
import { controlClass } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";
import type { OntologyMapDetailPanelLabels, OntologyMapDetailPanelProps } from "./detail-panel-props";
import type { AppAddress } from "@/shared/lib/navigation/app-address";

/** The end of a document's name tells two alike apart; the row leaves room for a name of ten or so. */
const SLUG_END = 5;
const SLUG_WHOLE = 10;
// Under eight characters of room the name takes a line of its own over the actions.
const SLUG_CLASS = "min-w-[8ch] flex-1 font-mono text-label text-[color:var(--map-panel-text-quaternary)]";

const FILLED_SKIN =
  "font-[var(--font-weight-emphasis)] border-[color:var(--map-panel-primary-border)] bg-[color:var(--map-panel-primary-surface)] text-[color:var(--map-panel-primary-text)] hover:border-[color:var(--map-panel-primary-border-hover)] hover:bg-[color:var(--map-panel-primary-surface-hover)]";
const QUIET_SKIN =
  "border-[color:var(--map-panel-action-border)] bg-[color:var(--map-panel-action-surface)] text-[color:var(--map-panel-text-secondary)] hover:border-[color:var(--map-panel-domain-border-hover)] hover:bg-[color:var(--map-panel-row-hover)] hover:text-[color:var(--map-panel-text-primary)]";

/**
 * A panel action chip: filled only for the one emphasised control, quiet everywhere else. `row`
 * is the label-type chip raised to the panel's 28px row, which is also its pressable floor.
 */
export function panelActionClass(filled: boolean, size: "row" | "md" = "md"): string {
  return controlClass({
    shape: "chip",
    size: size === "row" ? "sm" : "md",
    className: `shrink-0 ${size === "row" ? "min-h-7" : ""} ${filled ? FILLED_SKIN : QUIET_SKIN}`,
  });
}

/**
 * The slug an agent takes, the one press to that agent, the menus, and the step deeper. A
 * document's step is opening the document itself, its one filled control while nothing in the
 * panel needs a person.
 */
export function PanelFooter({
  slug,
  labels,
  onAskAgent,
  menus,
  documentAction,
  onOpenFullDetail,
}: {
  slug: string;
  labels: OntologyMapDetailPanelLabels;
  /** Present only where an agent panel exists; the panel covers the map's own agent tile. */
  onAskAgent?: () => void;
  menus: ReactNode;
  /** Present only for a document selection; replaces the full-detail step. */
  documentAction: { address: AppAddress; filled: boolean } | null;
  onOpenFullDetail: OntologyMapDetailPanelProps["onOpenFullDetail"];
}) {
  return (
    <div
      role="group"
      aria-label={labels.actionsGroupLabel}
      data-testid="map-detail-panel-footer"
      className="flex shrink-0 flex-wrap items-center gap-1.5 rounded-b-[var(--map-panel-radius)] border-t border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] px-[var(--map-panel-pad)] py-2.5"
    >
      <MiddleCutName
        path={slug}
        keepEnd={SLUG_END}
        wholeUpTo={SLUG_WHOLE}
        testId="map-detail-panel-slug"
        className={SLUG_CLASS}
      />
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
      {onAskAgent && labels.actionAskAgent ? (
        <button
          type="button"
          onClick={onAskAgent}
          aria-label={labels.actionAskAgent}
          title={labels.actionAskAgentTip}
          data-testid="map-detail-panel-action-ask-agent"
          className={`${panelActionClass(false)} gap-1`}
        >
          <MessageCircle size={ICON_SIZE.sm} aria-hidden />
          {labels.actionAskAgentShort ?? labels.actionAskAgent}
        </button>
      ) : null}
      {menus}
      {documentAction ? (
        <Link
          {...documentAction.address}
          data-testid="map-detail-panel-open-document"
          data-action-role={documentAction.filled ? "primary" : "secondary"}
          className={panelActionClass(documentAction.filled)}
        >
          {labels.actionDocument}
        </Link>
      ) : onOpenFullDetail ? (
        <button
          type="button"
          onClick={onOpenFullDetail}
          data-testid="map-detail-panel-open-full-detail"
          className={controlClass({
            shape: "chip",
            size: "md",
            className:
              "shrink-0 border-transparent px-2 text-[color:var(--map-panel-text-secondary)] hover:bg-[color:var(--map-panel-row-hover)] hover:text-[color:var(--map-panel-text-primary)]",
          })}
        >
          {labels.openFullDetail}
        </button>
      ) : null}
      </span>
    </div>
  );
}
