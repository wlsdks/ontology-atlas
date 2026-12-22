import { useLayoutEffect, useRef } from "react";
import { useTranslations } from "use-intl";

import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

/** Characters of a long branch name's end that never give way, as the file list keeps them. */
const NAME_END = 14;

/** The bar's space between the title and what stands on its line: the crumbs' gap and the meta's margin. */
const TITLE_GAP_PX = 12;
/** Under this many characters a cut name says nothing: the bar then gives it a line of its own. */
const LEAST_SHOWN_PX = 160;

/** The end of a name that a cut in its middle keeps; a short name is one piece. */
function piecesOf(name: string): [string, string] {
  return name.length > NAME_END * 2 ? [name.slice(0, -NAME_END), name.slice(-NAME_END)] : [name, ""];
}

/**
 * How wide the name may be so that the bar's facts and presses keep their natural widths beside it.
 * `null` before the row is laid out.
 */
function roomIn(row: HTMLElement): number | null {
  const actions = row.lastElementChild;
  const title = row.querySelector("[data-page-title]");
  if (row.clientWidth === 0 || !title || !actions || actions.contains(title)) return null;
  const cut = [...actions.querySelectorAll<HTMLElement>("[data-gives-way]")].reduce(
    (sum, part) => sum + Math.max(0, part.scrollWidth - part.clientWidth),
    0,
  );
  const style = getComputedStyle(row);
  const from = title.getBoundingClientRect().right - row.getBoundingClientRect().left + TITLE_GAP_PX;
  const gap = Number.parseFloat(style.columnGap) || 0;
  const edge = Number.parseFloat(style.paddingRight) || 0;
  return row.clientWidth - from - gap - actions.scrollWidth - cut - edge;
}

/**
 * The branch in the title bar; its remote branch is its hint. When the bar is short the middle of the
 * name gives way, measured before paint, so no number in the bar ever does. On no branch it says the
 * commit instead.
 */
export function BranchName({ status }: { status: GitStatusResult }) {
  const t = useTranslations("atlasGit");
  const ref = useRef<HTMLSpanElement>(null);
  const detached = status.detached === true;
  const name = detached ? (status.headShortHash ?? "") : (status.branch ?? "");

  useLayoutEffect(() => {
    const node = ref.current;
    const row = node?.closest<HTMLElement>("[data-page-header-row]");
    if (!node || !row || typeof ResizeObserver === "undefined") return undefined;
    const fit = () => {
      const room = roomIn(row);
      node.style.maxWidth = room === null || room < LEAST_SHOWN_PX ? "" : `${Math.floor(room)}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    if (row.lastElementChild) observer.observe(row.lastElementChild);
    return () => observer.disconnect();
  }, [name]);

  if (!name) return null;
  const [start, end] = piecesOf(name);
  return (
    <span
      ref={ref}
      data-testid="git-branch"
      title={status.upstream && !detached ? `${name} → ${status.upstream}` : name}
      className="inline-flex min-w-0 items-baseline gap-2 text-[color:var(--color-text-tertiary)]"
    >
      <span className={detached ? "font-mono text-label leading-label text-[color:var(--color-text-primary)]" : "flex min-w-0 font-mono text-label leading-label"}>
        <span className="min-w-0 truncate">{start}</span>
        {end ? <span className="flex-none whitespace-pre">{end}</span> : null}
      </span>
      {detached ? <span className="flex-none text-body leading-body">{t("bar.noBranch")}</span> : null}
    </span>
  );
}
