import type { Ref } from "react";
import { ListTree } from "lucide-react";
import { useTranslations } from "use-intl";

import type { ListedRefs } from "@/shared/contract/git-history";
import { controlClass } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { lookedAt, type GitPlace, type SideFold } from "@/widgets/git-repository";

/** In the title bar while the sidebar is folded: what is open in it, and the press that brings it back. */
export function SideOpener({ ref, fold, place, refs, reading }: {
  ref: Ref<HTMLButtonElement>;
  fold: SideFold;
  place: GitPlace;
  refs: ListedRefs | null;
  reading: "ontology" | "documents" | null;
}) {
  const t = useTranslations("atlasGit");
  if (!fold.hasOpener) return null;
  const looked = refs === null ? null : lookedAt(refs, place);
  const nameOfPlace = (): string => {
    switch (place.kind) {
      case "changes":
        return t("side.changes");
      case "history":
        return t("side.history");
      case "ontology":
        return t(`tabs.${reading ?? "ontology"}`);
      case "stash":
        // The words a person gave it.
        if (looked?.kind === "stash") return looked.stash.message;
        return t("side.stashes");
      case "left":
        return t("side.left");
      case "worktree":
        return looked?.kind === "commits" ? looked.name : t("side.worktrees");
      default:
        return place.name;
    }
  };
  const name = nameOfPlace();
  const press = t(fold.isShown ? "side.fold" : "side.unfold");
  return (
    <Tooltip side="bottom" content={`${name}, ${press}`}>
      <button
        ref={ref}
        type="button"
        data-testid="git-side-open"
        aria-expanded={fold.isShown}
        aria-controls="git-side"
        aria-label={`${name}, ${press}`}
        onClick={fold.toggle}
        className={controlClass({
          size: "md",
          tone: "secondary",
          hoverSurface: "lift",
          hoverInk: "strong",
          className: "ml-1 h-7 min-h-7 @max-fold/page:-mr-1 @max-fold/page:-ml-1 @max-fold/page:w-7 @max-fold/page:justify-center @max-fold/page:px-0 shrink-0 self-center whitespace-nowrap bg-[color:var(--color-overlay-1)] py-0 aria-expanded:bg-[color:var(--color-overlay-3)] aria-expanded:text-[color:var(--color-text-primary)]",
        })}
      >
        {/* Only its mark: a name would move the branch beside it from place to place. The press that brings the
            list on a narrow page wears another one. */}
        <ListTree aria-hidden size={ICON_SIZE.lg} />
      </button>
    </Tooltip>
  );
}
