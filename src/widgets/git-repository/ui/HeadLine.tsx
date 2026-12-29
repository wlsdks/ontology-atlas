import { createContext, use, type ReactNode, type Ref } from "react";
import { PanelLeft } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { IconButton } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

/** While the sidebar is folded, the press that brings it back; `null` while it stands. */
const Opener = createContext<ReactNode>(null);
export const SideOpenerOver = Opener.Provider;
export const useSideOpener = (): ReactNode => use(Opener);

/** The name over the list, wherever it stands. */
export const HEAD_NAME = "text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]";
/** The search lies over this line while it is open, so nothing under it is seen or takes the keyboard. */
export const UNDER_SEARCH = "in-data-searching:invisible";

/** Stands before the name, in the place of the mark that says what the name is of. */
export function SideOpener({ ref, onOpen }: { ref: Ref<HTMLButtonElement>; onOpen: () => void }) {
  const t = useTranslations("atlasGit.side");
  return (
    <IconButton ref={ref} label={t("unfold")} size="sm" tone="secondary" hoverInk="strong" hoverSurface="lift" data-testid="git-side-open" aria-controls="git-side" aria-expanded={false} onClick={onOpen} className="ml-1.5 size-7 shrink-0">
      <PanelLeft aria-hidden size={ICON_SIZE.md} />
    </IconButton>
  );
}

/** Over a list that has no head of its own, while the sidebar that would name it is folded: what the list is of. */
export function HeadLine({ name, className }: { name: string; className?: string | null }) {
  const opener = useSideOpener();
  if (opener === null) return null;
  return (
    <div data-testid="git-head-line" className={cn("flex h-11 shrink-0 items-center gap-1.75 pt-1", UNDER_SEARCH, className)}>
      {opener}
      <h2 className={cn("truncate", HEAD_NAME)}>{name}</h2>
    </div>
  );
}
