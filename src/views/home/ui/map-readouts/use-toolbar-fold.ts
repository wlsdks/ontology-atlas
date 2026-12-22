import { useLayoutEffect } from "react";

/**
 * What the map's toolbar gives up when its one row runs out of room, first to last: where you have
 * been before what you count, what you count before how you look, and the folder and the
 * conversation never. Each piece reads its own name in the toolbar's `data-toolbar-folded`.
 */
export const TOOLBAR_FOLDS = [
  "history-word", "workaround-detail", "workaround-word", "recheck-word", "search-word", "search-key", "view-word",
  "history-chip", "workaround-chip",
] as const;

/** The History chip folded to its icon and a two-digit count, in rem: its place while nothing was visited yet. */
const HISTORY_SEAT_REM = 4.25;

/**
 * The fewest folds that fit `room`, walked from the step that stands now, so a room that did not
 * change costs two readings. `needed` falls as the step rises. O(steps walked).
 */
export function foldFor(from: number, needed: (step: number) => number, room: number): number {
  let step = from;
  while (step < TOOLBAR_FOLDS.length && needed(step) > room) step += 1;
  while (step > 0 && needed(step - 1) <= room) step -= 1;
  return step;
}

function applyFold(toolbar: HTMLElement, step: number): void {
  toolbar.dataset.toolbarFold = String(step);
  toolbar.dataset.toolbarFolded = TOOLBAR_FOLDS.slice(0, step).join(" ");
}

function fitToolbar(toolbar: HTMLElement, chatReceded: boolean): void {
  const lane = toolbar.querySelector<HTMLElement>("[data-toolbar-lane]");
  const chat = toolbar.querySelector<HTMLElement>("[data-toolbar-right-column]");
  if (!lane || lane.offsetParent === null) return;
  const room = toolbar.getBoundingClientRect().width;
  const seat = HISTORY_SEAT_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const between = Number.parseFloat(getComputedStyle(toolbar).columnGap) || 0;
  const within = Number.parseFloat(getComputedStyle(lane).columnGap) || 0;
  const chatWidth = chat && !chatReceded ? chat.getBoundingClientRect().width + between : 0;
  const visited = toolbar.querySelector('[data-testid="topology-trail-chip"]') !== null;
  const historyFold = TOOLBAR_FOLDS.indexOf("history-chip");
  const needed = (step: number) => {
    applyFold(toolbar, step);
    lane.style.width = "max-content";
    const width = lane.getBoundingClientRect().width;
    lane.style.width = "";
    return Math.ceil(width) + (visited ? 0 : within + (step > historyFold ? 0 : seat)) + chatWidth;
  };
  applyFold(toolbar, foldFor(Number(toolbar.dataset.toolbarFold ?? 0), needed, room));
}

/** Folds the toolbar by what its pieces measure, before paint, whenever its room or what it holds changes. */
export function useToolbarFold(toolbar: HTMLElement | null, chatReceded: boolean): void {
  useLayoutEffect(() => {
    if (!toolbar) return;
    const fit = () => fitToolbar(toolbar, chatReceded);
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const sizes = new ResizeObserver(fit);
    sizes.observe(toolbar);
    for (const part of toolbar.querySelectorAll('[data-toolbar-right-column], [data-testid="map-command-bar"]')) sizes.observe(part);
    // A chip that arrives, or a count that changes its words, needs its room before it paints.
    const parts = new MutationObserver(fit);
    parts.observe(toolbar, { childList: true, characterData: true, subtree: true });
    return () => {
      sizes.disconnect();
      parts.disconnect();
    };
  }, [toolbar, chatReceded]);
}
