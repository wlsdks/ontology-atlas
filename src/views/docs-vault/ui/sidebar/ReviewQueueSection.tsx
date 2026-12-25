import type { useTranslations } from "use-intl";
import { ListChecks } from "lucide-react";
import { useUntoldPhrase, type ToReviewCounts } from "@/features/vault-ontology";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { cn } from "@/shared/lib/cn";
import { pageRowClass } from "@/shared/ui/page-ground";
import { controlClass } from "@/shared/ui/control-class";
import { Link } from "@/shared/ui/routing/link";

export interface ReviewQueueSectionProps {
  /** What Review lists in the whole folder: raised questions and code that moved, a concept once. */
  toReview: ToReviewCounts | null;
  t: ReturnType<typeof useTranslations<"vaultWidgets.parts.sidebar">>;
}

/**
 * The review queue as one row above the tree: how many concepts wait, and the way to Review,
 * where they are listed, or with none how many could not be compared. Nothing waiting among
 * concepts that all were draws nothing.
 */
export function ReviewQueueSection({ toReview, t }: ReviewQueueSectionProps) {
  const untoldPhrase = useUntoldPhrase();
  if (toReview === null || toReview.kind === "none") return null;
  const untold = toReview.untold > 0 ? untoldPhrase(toReview.untold) : null;
  const waiting = toReview.kind === "due" ? t("review.hubLink", { count: toReview.total }) : null;
  return (
    <section
      data-testid="docs-review-queue"
      data-review-count={toReview.kind === "due" ? toReview.total : undefined}
      className="flex-none py-1 pl-0.5"
    >
      <Link
        to="/$locale/changes/"
        data-testid="docs-review-queue-hub-link"
        title={[waiting, untold].filter((part) => part !== null).join(". ")}
        className={controlClass({
          shape: "row",
          size: "md",
          tone: "muted",
          hoverSurface: "lift",
          className: cn("gap-1.5 rounded-chip text-body tabular-nums", pageRowClass(false)),
        })}
      >
        <ListChecks size={ICON_SIZE.sm} aria-hidden className="shrink-0" />
        <span className="min-w-0 truncate">{waiting ?? untold}</span>
      </Link>
    </section>
  );
}
