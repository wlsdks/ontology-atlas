import { useLayoutEffect, useRef } from "react";
import { useTranslations } from "use-intl";

import { usePageFolds } from "@/shared/lib/navigation/use-page-folds";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";
import { Tooltip } from "@/shared/ui/hints/tooltip";

/** Characters of a long branch name's end that never give way, as the file list keeps them. */
const NAME_END = 14;
/** The same on a page that keeps the name on the bar's row, where nothing but this end may be left. */
const NAME_END_FOLDED = 10;

/** The bar's space between the title and what stands on its line: the crumbs' gap and the meta's margin. */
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
  // On a folded page the press for the list stands between the title and the name, which never leaves the row.
  const start = folds ? name.getBoundingClientRect().left : title.getBoundingClientRect().right + TITLE_GAP_PX;
  const from = start - row.getBoundingClientRect().left;
  const gap = Number.parseFloat(style.columnGap) || 0;
  const edge = Number.parseFloat(style.paddingRight) || 0;
  return row.clientWidth - from - widthBeside(name) - gap - actions.scrollWidth - cut - edge;
}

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
    name.style.maxWidth = room === null ? "" : `${Math.max(Math.ceil(kept), wholeCharacters(name, room))}px`;
    return;
  }
  const least = name.nextElementSibling ? LEAST_BESIDE_AN_AGENT_PX : LEAST_SHOWN_PX;
  name.style.maxWidth = room === null || room < least ? "" : `${Math.floor(room)}px`;
}

/**
 * The branch in the title bar; its hint names its remote branch and says how to switch, which Atlas
 * does not do. When the bar is short the middle of the name gives way, measured before paint, so no
 * number in the bar ever does; the hint and what is spoken keep it whole. On no branch it says the
 * commit instead, and the notice below the bar says how to get a branch.
 */
export function BranchName({ status }: { status: GitStatusResult }) {
  const t = useTranslations("atlasGit");
  const ref = useRef<HTMLSpanElement>(null);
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
  return (
    <Tooltip
      side="bottom"
      align="start"
      // It lies over the lists, which stay in reach of a press.
      panelClassName="pointer-events-none max-w-[min(20rem,calc(100vw-2rem))] px-3 py-2"
      content={
        <div data-testid="git-branch-hint" className="flex flex-col gap-1 break-words">
          <p>{status.upstream && !detached ? `${name} → ${status.upstream}` : name}</p>
          {detached ? null : <p className="text-[color:var(--color-text-secondary)]">{t("bar.switchHint")}</p>}
        </div>
      }
    >
      <span
        ref={ref}
        data-testid="git-branch"
        className="inline-flex min-w-0 items-baseline gap-2 @max-fold/page:overflow-hidden text-[color:var(--color-text-tertiary)]"
      >
        {end ? <span className="sr-only">{name}</span> : null}
        <span aria-hidden={end ? true : undefined} className={detached ? "font-mono text-label leading-label text-[color:var(--color-text-primary)]" : "flex min-w-0 font-mono text-label leading-label"}>
          <span data-gives-way="" className="min-w-0 truncate">{start}</span>
          {end ? <span data-name-end="" className="flex-none whitespace-pre">{end}</span> : null}
        </span>
        {detached ? <span className="flex-none text-body leading-body">{t("bar.noBranch")}</span> : null}
      </span>
    </Tooltip>
  );
}
