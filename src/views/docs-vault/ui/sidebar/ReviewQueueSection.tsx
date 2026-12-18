import type { useTranslations } from "use-intl";
import { ListChecks } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { controlClass } from "@/shared/ui/control-class";
import { Link } from "@/shared/ui/routing/link";
import type { ReviewQueueRow } from "@/shared/lib/open-vault/validation-protocol";

export interface ReviewQueueSectionProps {
  rows: ReviewQueueRow[];
  /** Still passed by the sidebar; the rows themselves are listed in Changes, not here. */
  selectedSlug?: string | null;
  onSelect?: (slug: string) => void;
  t: ReturnType<typeof useTranslations<"vaultWidgets.parts.sidebar">>;
}

/**
 * The review queue as one row above the tree: how many documents wait, and the way to Changes,
 * where they are listed with the code changes beside them. Nothing waiting draws nothing.
 */
export function ReviewQueueSection({ rows, t }: ReviewQueueSectionProps) {
  if (rows.length === 0) return null;
  return (
    <section
      data-testid="docs-review-queue"
      data-review-count={rows.length}
      className="flex-none border-b border-[color:var(--color-overlay-2)] px-0.5 py-1"
    >
      <Link
        to="/$locale/changes/"
        data-testid="docs-review-queue-hub-link"
        className={controlClass({
          shape: "row",
          size: "md",
          tone: "muted",
          hoverSurface: "lift",
          className: "gap-1.5 rounded-chip text-body tabular-nums",
        })}
      >
        <ListChecks size={ICON_SIZE.sm} aria-hidden className="shrink-0" />
        <span className="min-w-0 truncate">{t("review.hubLink", { count: rows.length })}</span>
      </Link>
    </section>
  );
}
