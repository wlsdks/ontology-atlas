import { useRef, type KeyboardEvent, type Ref } from "react";
import { flushSync } from "react-dom";
import { Search, X } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { IconButton } from "@/shared/ui";
import { Input } from "@/shared/ui/fields/input";
import { focusWithoutTooltip } from "@/shared/ui/hints/tooltip";
import { GIT_LIST_GROUND } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

interface Searching {
  search: string;
  /** Which commits it looks among. */
  hint: string;
  onSearch: (text: string) => void;
  /** Enter: the first commit found is opened, and the typing goes on. */
  onOpenFirst: () => void;
  /** Down: the keyboard goes on to the commits. */
  onEnterList: () => void;
}

/** Folded into its icon over the list's first line; open it lies over that line. Lies in what `isOpen` marks `data-searching`. */
export function FoldedSearch({ isOpen, onOpen, ...searching }: Searching & { isOpen: boolean; onOpen: (isOpen: boolean) => void }) {
  const t = useTranslations("atlasGit");
  const icon = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const close = () => {
    flushSync(() => {
      if (searching.search !== "") searching.onSearch("");
      onOpen(false);
    });
    focusWithoutTooltip(icon.current, { preventScroll: true });
  };
  if (!isOpen) {
    return (
      <IconButton
        ref={icon}
        label={searching.hint}
        size="sm"
        tone="secondary"
        hoverInk="strong"
        hoverSurface="lift"
        data-testid="git-commit-search-open"
        onClick={() => {
          flushSync(() => onOpen(true));
          field.current?.focus({ preventScroll: true });
        }}
        className="absolute top-2.5 right-2.5 size-7"
      >
        <Search aria-hidden size={ICON_SIZE.md} />
      </IconButton>
    );
  }
  return (
    <div
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== "Escape" || isImeComposing(event)) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
      className={cn("absolute top-2 right-2.5 -left-1.5 flex h-8 items-center gap-1", GIT_LIST_GROUND)}
    >
      <CommitSearch {...searching} ref={field} className="min-w-0 flex-1" />
      <IconButton label={t("history.closeSearch")} size="sm" tone="secondary" hoverInk="strong" hoverSurface="lift" data-testid="git-commit-search-close" onClick={close} className="size-7 shrink-0">
        <X aria-hidden size={ICON_SIZE.md} />
      </IconButton>
    </div>
  );
}

/** Looks for a commit by its message, author or hash, in the row over the list. */
export function CommitSearch({ ref, search, hint, onSearch, onOpenFirst, onEnterList, className }: Searching & { ref?: Ref<HTMLInputElement>; className?: string }) {
  const t = useTranslations("atlasGit");
  return (
    <div className={cn("relative", className)}>
      <Search aria-hidden size={ICON_SIZE.md} className="pointer-events-none absolute top-1/2 left-2.5 z-1 -translate-y-1/2 text-[color:var(--color-text-tertiary)]" />
      <Input
        ref={ref}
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
