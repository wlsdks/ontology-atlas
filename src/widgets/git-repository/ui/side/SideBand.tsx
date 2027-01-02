import { useId, type ReactNode, type Ref } from "react";
import { ChevronDown, PanelLeft } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useDismissibleMenu } from "@/shared/lib/overlays/use-dismissible-menu";
import { IconButton, RowButton } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { GIT_LIST_WIDTH } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { INK, SIDE_INSET } from "./side-class";
import { HereMark } from "./side-marks";
import { SideName } from "./SideName";
import type { SideFold } from "./use-side-fold";

/** Opens the list of branches under the band; `null` where another place of the page does. */
export type BranchPicker = (menu: { id: string; close: () => void }) => ReactNode;

/** Where the person stands: the checked-out branch, or the commit that stands without one. */
export function SideBand({ name, isCommit, upstream, facts, picker, isReady, isOpen, isInBar, fold, foldRef }: {
  name: string;
  isCommit: boolean;
  /** The branch it follows. */
  upstream: string | null;
  /** `null` where nothing is to be said: the name then stands at the middle of the band. */
  facts: ReactNode | null;
  picker: BranchPicker | null;
  /** The branches are read. */
  isReady: boolean;
  /** The list beside shows this branch. */
  isOpen: boolean;
  /** First in the bar, while no sidebar stands beside the page. */
  isInBar: boolean;
  /** `null` while a sidebar with a band of its own lies over this one. */
  fold: SideFold | null;
  foldRef?: Ref<HTMLButtonElement>;
}) {
  const t = useTranslations("atlasGit.side");
  const listId = useId();
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true, closeOnBack: true });
  const isAlone = facts === null;
  const words = (
    <>
      <span aria-hidden className={cn("absolute left-[calc(var(--git-name)-1.8125rem)] flex", isAlone ? "top-6" : "top-3.5")}><HereMark /></span>
      <span className="flex min-w-0 flex-col items-start">
        <span className="flex max-w-full items-center gap-1.5">
          <SideName name={name} hasPrefix={!isCommit} prefixInk={INK.plain} className={cn("text-body-lg", INK.strong, isCommit ? "font-mono font-[var(--font-weight-emphasis)]" : "font-[var(--font-weight-strong)]")} />
          {picker === null ? null : <ChevronDown aria-hidden size={ICON_SIZE.sm} className={cn("shrink-0", INK.plain)} />}
        </span>
        {isAlone ? null : <span data-testid="git-band-facts" className={cn("mt-px flex min-h-4 max-w-full min-w-0 text-label font-normal whitespace-nowrap", INK.plain)}>{facts}</span>}
      </span>
    </>
  );
  const seat = cn("h-full w-full pb-0 pl-(--git-name)", isAlone ? "items-center pt-0" : "items-start pt-2.75", fold === null ? "pr-5 @max-[30rem]/git:pr-1" : "pr-12 @max-[44rem]/git:pr-10");
  return (
    <div ref={ref} data-testid="git-band" data-band={isCommit ? undefined : ""} className={cn("relative h-16", isInBar ? cn("min-w-0", GIT_LIST_WIDTH, "@max-fold/page:w-62.5", SIDE_INSET) : "shrink-0")}>
      {picker === null ? (
        <div className={cn("flex", seat)}>{words}</div>
      ) : (
        <span data-testid="git-branch" className="block h-full">
          <Tooltip side="bottom" align="start" panelClassName="pointer-events-none max-w-[min(20rem,calc(100vw-2rem))] px-3 py-2" content={<p data-testid="git-branch-hint" className="break-words">{upstream === null ? name : `${name} → ${upstream}`}</p>}>
            <RowButton
              data-testid="git-branch-press"
              aria-haspopup="listbox"
              aria-current={isOpen ? "true" : undefined}
              aria-expanded={open}
              aria-controls={open ? listId : undefined}
              aria-disabled={!isReady || undefined}
              onClick={() => isReady && setOpen(!open)}
              className={cn(seat, "isolate min-h-0 gap-0 rounded-none hover:bg-transparent focus-visible:ring-0 before:absolute before:inset-y-1.5 before:right-2.5 before:left-(--side-inset) before:-z-1 before:rounded-card before:transition-colors hover:before:bg-[color:var(--color-overlay-1)] focus-visible:before:ring-2 focus-visible:before:ring-inset focus-visible:before:ring-[color:var(--color-indigo-focus-ring)]")}
            >
              {words}
            </RowButton>
          </Tooltip>
        </span>
      )}
      {fold === null ? null : <IconButton ref={foldRef} label={t(isInBar ? "unfold" : "fold")} size="sm" tone="secondary" hoverInk="strong" hoverSurface="lift" data-testid={isInBar ? "git-side-open" : "git-side-fold"} aria-controls="git-side" aria-expanded={!isInBar} onClick={fold.toggle} className={cn("absolute right-3 size-7 @max-[44rem]/git:right-1", isAlone ? "top-4.5" : "top-2")}>
        <PanelLeft aria-hidden size={ICON_SIZE.md} />
      </IconButton>}
      {open && isReady && picker !== null ? <div className="absolute top-full left-(--side-inset)">{picker({ id: listId, close: () => setOpen(false) })}</div> : null}
    </div>
  );
}
