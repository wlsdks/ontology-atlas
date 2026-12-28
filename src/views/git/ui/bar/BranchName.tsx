import { useId, useLayoutEffect, useRef } from "react";
import { ChevronDown, GitBranch } from "lucide-react";
import { useTranslations } from "use-intl";

import { usePageFolds } from "@/shared/lib/navigation/use-page-folds";
import type { ListedRefs } from "@/shared/contract/git-history";
import { useDismissibleMenu } from "@/shared/lib/overlays/use-dismissible-menu";
import { cn } from "@/shared/lib/cn";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";
import { controlClass } from "@/shared/ui";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { ACTIONS_FOLDED } from "@/shared/ui/layout/page-header-bar";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useCommitAge } from "@/widgets/git-repository";

import { BranchFinder } from "./BranchFinder";

/** Characters of a long branch name's end that never give way, as the file list keeps them. */
const NAME_END = 14;
/** The same on a page that keeps the name on the bar's row, where nothing but this end may be left. */
const NAME_END_FOLDED = 10;

/** The bar's space between the folder and what stands on its line: the crumbs' gap and the meta's margin. */
const TITLE_GAP_PX = 12;
/** Under this many characters a cut name says nothing: the bar then gives it a line of its own. */
const LEAST_SHOWN_PX = 160;
/** Beside an agent line it goes down to its kept end: a line that comes and goes by itself should not move the page. */
const LEAST_BESIDE_AN_AGENT_PX = 112;

/** The end of a name that a cut in its middle keeps; a short name is one piece. */
function piecesOf(name: string, end: number): [string, string] {
  return name.length > end * 2 ? [name.slice(0, -end), name.slice(-end)] : [name, ""];
}

/** The width of what stands after the name, the space before each part with it. */
function widthBeside(name: HTMLElement): number {
  let width = 0;
  for (let part = name.nextElementSibling; part; part = part.nextElementSibling) {
    width += part.getBoundingClientRect().width + (Number.parseFloat(getComputedStyle(part).marginLeft) || 0);
  }
  return width;
}

/**
 * How wide the name may be so that the agent line, the bar's facts and its presses keep their natural
 * widths beside it. `null` before the row is laid out.
 */
function roomIn(row: HTMLElement, name: HTMLElement, folds: boolean): number | null {
  const actions = row.lastElementChild;
  const title = row.querySelector("[data-page-title]");
  if (row.clientWidth === 0 || !title || !actions || actions.contains(title)) return null;
  const cut = [...actions.querySelectorAll<HTMLElement>("[data-gives-way]")].reduce(
    (sum, part) => sum + Math.max(0, part.scrollWidth - part.clientWidth),
    0,
  );
  const style = getComputedStyle(row);
  // On a folded page the name never leaves the row; elsewhere it may stand on the line under it while this asks.
  const before = [...title.parentElement!.querySelectorAll("[data-page-title], [data-folder-seat]")].map((part) => part.getBoundingClientRect().right);
  const start = folds ? name.getBoundingClientRect().left : Math.max(...before) + TITLE_GAP_PX;
  const from = start - row.getBoundingClientRect().left;
  const gap = Number.parseFloat(style.columnGap) || 0;
  const edge = Number.parseFloat(style.paddingRight) || 0;
  return row.clientWidth - from - widthBeside(name) - gap - actions.scrollWidth - cut - edge;
}

/** What stands in the press beside the name's letters: its insets, the glyph, the chevron and their gaps. */
const PRESS_PX = 54;
/** Of that, the glyph and its gap, which leave with the bar's presses. */
const GLYPH_PX = 18;

/** Of `room`, what the kept end and whole characters of the start fill: a cut inside one would leave a gap. */
function wholeCharacters(name: HTMLElement, room: number): number {
  const end = name.querySelector<HTMLElement>("[data-name-end]");
  const kept = end?.getBoundingClientRect().width ?? 0;
  const letter = kept / (end?.textContent?.length || 1);
  return letter > 0 && room > kept ? kept + Math.floor((room - kept) / letter) * letter : room;
}

/** Cuts the name to its room, or leaves it whole for the bar to give it a line of its own. */
function fit(name: HTMLElement | null, folds: boolean) {
  const row = name?.closest<HTMLElement>("[data-page-header-row]");
  if (!name || !row) return;
  const room = roomIn(row, name, folds);
  if (folds) {
    const kept = name.querySelector("[data-name-end]")?.getBoundingClientRect().width ?? 0;
    const beside = row.hasAttribute("data-actions-folded") ? PRESS_PX - GLYPH_PX : PRESS_PX;
    name.style.maxWidth = room === null ? "" : `${Math.max(Math.ceil(kept), wholeCharacters(name, room - beside)) + beside}px`;
    return;
  }
  const least = name.nextElementSibling ? LEAST_BESIDE_AN_AGENT_PX : LEAST_SHOWN_PX;
  const start = name.querySelector<HTMLElement>("[data-gives-way]");
  const kept = name.querySelector("[data-name-end]")?.getBoundingClientRect().width ?? 0;
  if (start) start.dataset.givesWay = String(Math.max(0, Math.ceil(least - PRESS_PX - kept)));
  name.style.maxWidth = room === null || room < least ? "" : `${Math.floor(room)}px`;
}

/**
 * The branch in the title bar, whose press opens the list of branches; its hint names its remote branch. When the bar is short the middle of the name gives way, measured before paint, so no
 * number in the bar ever does; the hint and what is spoken keep it whole. On no branch it says the
 * commit instead, and the notice below the bar says how to get a branch.
 */
export function BranchName({ status, refs, onSwitch, onRead, onNew }: {
  status: GitStatusResult;
  /** `null` until the names are read. */
  refs: ListedRefs | null;
  onSwitch: (branch: string) => void;
  onRead: (branch: string) => void;
  onNew: (name: string) => void;
}) {
  const t = useTranslations("atlasGit");
  const ageOf = useCommitAge();
  const ref = useRef<HTMLSpanElement>(null);
  const listId = useId();
  const { open, setOpen, ref: around } = useDismissibleMenu({ closeOnFocusAway: true });
  const folds = usePageFolds();
  const detached = status.detached === true;
  const name = detached ? (status.headShortHash ?? "") : (status.branch ?? "");

  // After every render: the agent line beside it comes, goes and changes its words in the same one.
  useLayoutEffect(() => fit(ref.current, folds));
  useLayoutEffect(() => {
    const node = ref.current;
    const row = node?.closest<HTMLElement>("[data-page-header-row]");
    if (!node || !row || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => fit(node, folds));
    observer.observe(row);
    if (row.lastElementChild) observer.observe(row.lastElementChild);
    const folder = row.querySelector("[data-folder-seat]");
    if (folder) observer.observe(folder);
    return () => observer.disconnect();
  }, [name, folds]);

  if (!name) return null;
  const [start, end] = piecesOf(name, folds ? NAME_END_FOLDED : NAME_END);
  const goOn = <Args extends unknown[]>(then: (...args: Args) => void) => (...args: Args) => {
    setOpen(false);
    then(...args);
  };
  const label = (
    <button
      type="button"
      data-testid="git-branch-press"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-disabled={refs === null || undefined}
      onClick={() => refs !== null && setOpen(!open)}
      className={controlClass({ shape: "row", active: open, className: "h-8 min-h-0 w-auto min-w-0 max-w-full gap-1.5 px-2 py-0" })}
    >
      {/* Gives its room to the name where the bar has the least. */}
      <GitBranch aria-hidden size={ICON_SIZE.sm} className={cn("shrink-0 text-[color:var(--color-text-tertiary)]", ACTIONS_FOLDED.gone)} />
      {end ? <span className="sr-only">{name}</span> : null}
      <span aria-hidden={end ? true : undefined} className={cn("flex min-w-0 text-[color:var(--color-text-primary)]", detached ? "font-mono text-label leading-label" : "text-body leading-body")}>
        <span data-gives-way="" className="min-w-0 truncate">{start}</span>
        {end ? <span data-name-end="" className="flex-none whitespace-pre">{end}</span> : null}
      </span>
      {detached ? <span className="flex-none text-body leading-body text-[color:var(--color-text-tertiary)]">{t("bar.noBranch")}</span> : null}
      <ChevronDown aria-hidden size={ICON_SIZE.sm} className="shrink-0 text-[color:var(--color-text-tertiary)]" />
    </button>
  );
  return (
    <span ref={ref} data-testid="git-branch" className={cn("-ml-2 inline-flex min-w-0 self-center")}>
      <span ref={around} className="relative inline-flex min-w-0 max-w-full">
        <Tooltip
          side="bottom"
          align="start"
          // It lies over the lists, which stay in reach of a press.
          panelClassName="pointer-events-none max-w-[min(20rem,calc(100vw-2rem))] px-3 py-2"
          content={<p data-testid="git-branch-hint" className="break-words">{status.upstream && !detached ? `${name} → ${status.upstream}` : name}</p>}
        >
          {label}
        </Tooltip>
        {open && refs !== null ? <BranchFinder id={listId} refs={refs} ageOf={ageOf} onSwitch={goOn(onSwitch)} onRead={goOn(onRead)} onNew={goOn(onNew)} /> : null}
      </span>
    </span>
  );
}
