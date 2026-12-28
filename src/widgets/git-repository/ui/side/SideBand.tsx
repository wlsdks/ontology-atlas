import { useId, type ReactNode } from "react";
import { ChevronDown, PanelLeft } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useDismissibleMenu } from "@/shared/lib/overlays/use-dismissible-menu";
import { IconButton, RowButton } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { BAND_GROUND, INK } from "./side-class";
import { HereMark } from "./side-marks";
import { SideName } from "./SideName";
import type { SideFold } from "./use-side-fold";

/** Opens the list of branches under the band; `null` where another place of the page does. */
export type BranchPicker = (menu: { id: string; close: () => void; ageOf: (isoTime: string) => string }) => ReactNode;

/** Where the person stands: the checked-out branch, or the commit that stands without one. */
export function SideBand({ name, isCommit, upstream, facts, picker, ageOf, isReady, isOpen, fold }: {
  name: string;
  isCommit: boolean;
  /** The branch it follows. */
  upstream: string | null;
  facts: ReactNode;
  picker: BranchPicker | null;
  /** The sidebar's words for a time, so the picker says the same. */
  ageOf: (isoTime: string) => string;
  /** The branches are read. */
  isReady: boolean;
  /** The list beside shows this branch. */
  isOpen: boolean;
  fold: SideFold;
}) {
  const t = useTranslations("atlasGit.side");
  const listId = useId();
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const words = (
    <>
      <span aria-hidden className="absolute top-3.5 left-[calc(var(--git-edge)-1.8125rem)] flex"><HereMark /></span>
      <span className="flex min-w-0 flex-col items-start">
        <span className="flex max-w-full items-center gap-1.5">
          <SideName name={name} hasPrefix={!isCommit} prefixInk={INK.plain} className={cn("text-body-lg", INK.strong, isCommit ? "font-mono font-[var(--font-weight-emphasis)]" : "font-[var(--font-weight-strong)]")} />
          {picker === null ? null : <ChevronDown aria-hidden size={ICON_SIZE.sm} className={cn("shrink-0", INK.plain)} />}
        </span>
        <span data-testid="git-band-facts" className={cn("flex min-h-4 max-w-full min-w-0 text-label font-normal whitespace-nowrap", INK.plain)}>{facts}</span>
      </span>
    </>
  );
  const seat = "h-full w-full items-start pt-2.75 pr-12 pb-0 pl-(--git-edge)";
  return (
    <div ref={ref} data-testid="git-band" className={cn("relative h-16 shrink-0", BAND_GROUND)}>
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
              className={cn(seat, "min-h-0 gap-0 rounded-none hover:bg-[color:var(--color-overlay-1)] focus-visible:ring-inset")}
            >
              {words}
            </RowButton>
          </Tooltip>
        </span>
      )}
      <IconButton label={t("fold")} size="sm" tone="muted" hoverInk="strong" hoverSurface="lift" data-testid="git-side-fold" aria-controls="git-side" aria-expanded onClick={fold.toggle} className="absolute top-2.5 right-3 size-7">
        <PanelLeft aria-hidden size={ICON_SIZE.md} />
      </IconButton>
      {open && isReady && picker !== null ? <div className="absolute top-full left-(--side-inset)">{picker({ id: listId, close: () => setOpen(false), ageOf })}</div> : null}
    </div>
  );
}
