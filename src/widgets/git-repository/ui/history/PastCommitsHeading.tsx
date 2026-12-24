import { ChevronDown, ChevronUp } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { controlClass } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

/**
 * The past commits' heading and their search. Below the files it is a press that brings the commits up
 * and takes them down again, and it stays at the column's foot; with nothing uncommitted it stands at
 * the column's top.
 */
export function PastCommitsHeading({ search, onSearch, press }: {
  search: string;
  /** `null` before the first commit: there is nothing to search. */
  onSearch: ((text: string) => void) | null;
  /** `null` where the commits always stand under the heading. */
  press: { isUp: boolean; onPress: () => void } | null;
}) {
  const t = useTranslations("atlasGit");
  const words = "text-body font-[var(--font-weight-emphasis)] whitespace-nowrap text-[color:var(--color-text-primary)]";
  const Chevron = press?.isUp ? ChevronUp : ChevronDown;
  return (
    <>
      <h2 className={cn("flex min-w-0", words)}>
        {press ? (
          <button
            type="button"
            data-testid="git-commits-up"
            aria-label={press.isUp ? t("history.backToFiles") : undefined}
            onClick={press.onPress}
            className={controlClass({ shape: "link", size: "lg", className: cn("gap-2", words) })}
          >
            {t("history.title")}
            <Chevron aria-hidden size={ICON_SIZE.sm} className="text-[color:var(--color-text-tertiary)]" />
          </button>
        ) : (
          t("history.title")
        )}
      </h2>
      {onSearch ? <Input
        type="search"
        size={press ? "sm" : "md"}
        aria-label={t("history.search")}
        placeholder={t("history.search")}
        data-testid="git-commit-search"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        className={cn(
          // The hidden clear mark would keep its width and cut the hint.
          "ml-auto shrink-0 [&_input:placeholder-shown::-webkit-search-cancel-button]:hidden",
          press ? "w-54 @max-[1036px]/git:w-51" : "w-60 @max-[1036px]/git:w-52",
        )}
      /> : null}
    </>
  );
}
