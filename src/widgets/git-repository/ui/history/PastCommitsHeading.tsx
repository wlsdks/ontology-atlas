import { ChevronDown } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { controlClass } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { PastCommits } from "../../model/use-past-commits";

/**
 * The past commits' heading and their search. Below the files it is a press that brings the commits up,
 * and it stays at the column's foot; with nothing uncommitted it stands at the column's top.
 */
export function PastCommitsHeading({ search, onSearch, shown, onBringUp }: {
  search: string;
  onSearch: (text: string) => void;
  shown: PastCommits | null;
  /** `null` where the commits already stand under the heading. */
  onBringUp: (() => void) | null;
}) {
  const t = useTranslations("atlasGit");
  const words = "text-body font-[var(--font-weight-emphasis)] whitespace-nowrap text-[color:var(--color-text-primary)]";
  return (
    <>
      <h2 className={cn("flex", words)}>
        {onBringUp ? (
          <button type="button" onClick={onBringUp} className={controlClass({ shape: "link", size: "lg", className: cn("gap-2", words) })}>
            {t("history.title")}
            <ChevronDown aria-hidden size={ICON_SIZE.sm} className="text-[color:var(--color-text-tertiary)]" />
          </button>
        ) : (
          t("history.title")
        )}
      </h2>
      {shown?.query && shown.commits.length > 0 ? (
        <span role="status" className="text-label whitespace-nowrap text-[color:var(--color-text-tertiary)] tabular-nums">
          {shown.more ? t("history.foundMore", { count: shown.commits.length }) : t("history.found", { count: shown.commits.length })}
        </span>
      ) : null}
      <Input
        type="search"
        size={onBringUp ? "sm" : "md"}
        aria-label={t("history.search")}
        placeholder={t("history.search")}
        data-testid="git-commit-search"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        className={cn("ml-auto [&_input]:text-ellipsis", onBringUp ? "w-54 @max-[1036px]/git:w-51" : "w-60 @max-[1036px]/git:w-52")}
      />
    </>
  );
}
