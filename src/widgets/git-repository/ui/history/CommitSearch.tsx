import { Search } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { Input } from "@/shared/ui/fields/input";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

/** Looks for a commit by its message, author or hash, in the row over the list. */
export function CommitSearch({ search, hint, onSearch, onOpenFirst, onEnterList, className }: {
  search: string;
  /** Which commits it looks among. */
  hint: string;
  onSearch: (text: string) => void;
  /** Enter: the first commit found is opened, and the typing goes on. */
  onOpenFirst: () => void;
  /** Down: the keyboard goes on to the commits. */
  onEnterList: () => void;
  className?: string;
}) {
  const t = useTranslations("atlasGit");
  return (
    <div className={cn("relative", className)}>
      <Search aria-hidden size={ICON_SIZE.md} className="pointer-events-none absolute top-1/2 left-2.5 z-1 -translate-y-1/2 text-[color:var(--color-text-tertiary)]" />
      <Input
        type="search"
        size="md"
        title={t("history.search")}
        aria-label={hint}
        placeholder={hint}
        data-testid="git-commit-search"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        onKeyDown={(event) => {
          if (isImeComposing(event) || (event.key !== "Enter" && event.key !== "ArrowDown")) return;
          event.preventDefault();
          if (event.key === "Enter") onOpenFirst();
          else onEnterList();
        }}
        // The hidden clear mark would keep its width and cut the hint.
        className="[&_input]:pl-8 [&_input:placeholder-shown::-webkit-search-cancel-button]:hidden"
      />
    </div>
  );
}
