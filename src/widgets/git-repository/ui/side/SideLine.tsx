import type { ReactNode } from "react";
import { Check, ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { RowButton } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { apartOf, type SideLevel, type SideRow } from "../../lib/side-rows";
import { CutName } from "../CutName";
import { ListLine } from "../ListLine";

const PRIMARY = "text-[color:var(--color-text-primary)]";
const SECONDARY = "text-[color:var(--color-text-secondary)]";
const TERTIARY = "text-[color:var(--color-text-tertiary)]";

/** Before the name: a chevron or the tick of the checked-out branch. */
const SLOT: Readonly<Record<SideLevel, string>> = { 0: "w-7", 1: "w-10.5", 2: "w-14" };
/** A longer name is cut in its middle and keeps this much of its end. */
const WHOLE_UP_TO = 26;
const KEPT_END = 10;
/** Past this a number says only that there are many. */
const MOST = 99;

const capped = (count: number) => (count > MOST ? `${MOST}+` : `${count}`);

/** One line of the sidebar. The open one takes the ground of the list beside it and touches it. */
export function SideLine({ row, index, top, height, isOpen, reading, tabIndex, onFocus, onPress }: {
  row: SideRow;
  index: number;
  top: number;
  height: number;
  isOpen: boolean;
  reading: "ontology" | "documents" | null;
  tabIndex: number;
  onFocus: (index: number) => void;
  onPress: () => void;
}) {
  const t = useTranslations("atlasGit");
  const place = { "data-row-index": index, tabIndex, onFocus: () => onFocus(index) };

  const level: SideLevel = row.kind === "place" || row.kind === "section" ? 0 : row.kind === "name" ? row.level : 1;
  const branch = row.kind === "name" ? row.branch : null;
  const isCurrent = branch?.isCurrent === true;
  const isFolding = row.kind === "section" || row.kind === "folder";
  const apart = apartOf(branch);

  if (row.kind === "note") {
    const words = row.says === "more" ? t("side.more", { count: row.count }) : t(row.says === "noStashes" ? "side.noStashes" : "side.noMatch");
    return (
      <ListLine top={top} height={height} className="items-center pr-5">
        {/* A stop of the arrows too, or the keyboard would end on a line it cannot leave. */}
        <span {...place} role={row.says === "noMatch" ? "status" : undefined} className={cn("ml-[calc(var(--git-edge)+0.875rem)] min-w-0 truncate rounded-micro text-body focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]", row.says === "noMatch" && "ml-(--git-edge)", TERTIARY)}>
          {words}
        </span>
      </ListLine>
    );
  }

  const name =
    row.kind === "place"
      ? row.place.kind === "ontology"
        ? t(`tabs.${reading ?? "ontology"}`)
        : t(row.place.kind === "changes" ? "side.changes" : "side.history")
      : row.kind === "section"
        ? t(`side.${row.section}`)
        : row.kind === "submodule"
          ? row.path
          : row.name;
  const title = row.kind === "name" ? row.title : name;
  const beside: ReactNode =
    row.kind === "place"
      ? row.count !== null && capped(row.count)
      : isFolding
        ? !row.isOpen && capped(row.count)
        : row.kind === "submodule"
          ? <span className="font-mono">{row.hash.slice(0, 7)}</span>
          : apart !== null && [apart.ahead > 0 && `${capped(apart.ahead)}↑`, apart.behind > 0 && `${capped(apart.behind)}↓`].filter(Boolean).join(" ");
  const spokenApart = apart && [apart.ahead > 0 && t("bar.toPush", { count: apart.ahead }), apart.behind > 0 && t("bar.toPull", { count: apart.behind })].filter(Boolean).join(", ");
  const ink = isOpen || isCurrent ? PRIMARY : level === 0 ? SECONDARY : TERTIARY;
  const content = (
    <>
      <span aria-hidden className={cn("flex shrink-0 justify-end pr-1.5", SLOT[level], isCurrent || isOpen ? PRIMARY : TERTIARY)}>
        {isFolding ? <ChevronRight size={ICON_SIZE.sm} className={cn("transition-transform", row.isOpen && "rotate-90")} /> : isCurrent ? <Check size={ICON_SIZE.sm} /> : null}
      </span>
      <CutName name={name} title={title} wholeUpTo={WHOLE_UP_TO} keepEnd={KEPT_END} className="flex-1" />
      {beside ? (
        <span data-side-beside="" className={cn("shrink-0 pl-2 text-label font-normal tabular-nums", TERTIARY)}>
          {spokenApart ? <><span aria-hidden>{beside}</span><span className="sr-only">{spokenApart}</span></> : beside}
        </span>
      ) : null}
    </>
  );
  const frame = "ml-[calc(var(--git-edge)-1.75rem)] h-7 min-h-0 min-w-0 rounded-r-none rounded-l-card gap-0 py-0 pl-0 text-body whitespace-nowrap";
  return (
    <ListLine top={top} height={height} data-testid="git-side-row" data-side={row.key}>
      {row.kind === "submodule" ? (
        <div {...place} className={cn(frame, "mr-2.5 flex flex-1 items-center rounded-r-card pr-2.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]", ink)}>{content}</div>
      ) : (
        <RowButton
          {...place}
          aria-current={isOpen ? "true" : undefined}
          aria-expanded={isFolding ? row.isOpen : undefined}
          onClick={onPress}
          className={cn(frame, "w-auto flex-1", ink, isOpen ? "bg-[color:var(--color-panel)] pr-5 font-[var(--font-weight-emphasis)]" : "mr-2.5 rounded-r-card pr-2.5 hover:bg-[color:var(--color-overlay-1)]")}
        >
          {content}
        </RowButton>
      )}
    </ListLine>
  );
}
