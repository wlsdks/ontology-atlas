import type { ReactNode } from "react";
import { MessageCircle } from "lucide-react";
import { Link } from '@/shared/ui/routing/link';
import { controlClass } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { OntologyMapDetailPanelLabels, OntologyMapDetailPanelProps } from "./detail-panel-props";
import type { AppAddress } from "@/shared/lib/navigation/app-address";

const FILLED_SKIN =
  "font-[var(--font-weight-emphasis)] border-[color:var(--map-panel-primary-border)] bg-[color:var(--map-panel-primary-surface)] text-[color:var(--map-panel-primary-text)] hover:border-[color:var(--map-panel-primary-border-hover)] hover:bg-[color:var(--map-panel-primary-surface-hover)]";
const QUIET_SKIN =
  "border-[color:var(--map-panel-action-border)] bg-[color:var(--map-panel-action-surface)] text-[color:var(--map-panel-text-secondary)] hover:border-[color:var(--map-panel-domain-border-hover)] hover:bg-[color:var(--map-panel-row-hover)] hover:text-[color:var(--map-panel-text-primary)]";

/** A way on that stands beside the actions and is none of them. */
export const quietStepClass = (more = "") =>
  controlClass({
    shape: "chip",
    size: "md",
    className: `shrink-0 border-transparent px-2 text-[color:var(--map-panel-text-secondary)] hover:bg-[color:var(--map-panel-row-hover)] hover:text-[color:var(--map-panel-text-primary)] ${more}`,
  });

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
 * The one press to the agent, the menus, and the step deeper. A
 * document's step is opening the document itself, its one filled control while nothing in the
 * panel needs a person.
 */
export function PanelFooter({
  labels,
  before = null,
  onAskAgent,
  menus,
  documentAction,
  onOpenFullDetail,
}: {
  labels: OntologyMapDetailPanelLabels;
  /** Stands at the left end, over no width of its own, so it moves nothing as it comes. */
  before?: ReactNode;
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
      {before}
      <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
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
          className={quietStepClass()}
        >
          {labels.openFullDetail}
        </button>
      ) : null}
      </span>
    </div>
  );
}
