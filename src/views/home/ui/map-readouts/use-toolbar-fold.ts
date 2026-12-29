import { useLayoutEffect } from "react";

/**
 * What the map's toolbar gives up when its one row runs out of room, first to last: the words of the
 * chosen set's check, whose icon says what it does, and the end of the set's name; then where you have
 * been, then Search, whose place and key people know, then View's own word, then the agent changes' word;
 * what to review keeps its word past those, since a bare number says nothing. The conversation never
 * folds. The last ones leave View and the folder their icons alone and take the air between the
 * pieces, for a map left between a list and a panel.
 * Each piece reads its own name in the toolbar's `data-toolbar-folded`.
 */
export const TOOLBAR_FOLDS = [
  "set-check-word", "set-name",
  "history-word", "workaround-detail", "workaround-word", "search-key", "search-word", "view-word", "changes-word", "recheck-word",
  "history-chip", "workaround-chip", "view-name", "folder-word", "menu-mark", "bar-air",
] as const;

/** The folder's name stays readable down to this many rem, about eight characters. */
const FOLDER_NAME_FLOOR_REM = 4;

/** From this step the folder's name counts at its narrowest: it shrinks before View loses the shape's name. */
const FOLDER_SHRINKS_FROM = TOOLBAR_FOLDS.indexOf("view-name");

/** The set's chip keeps this many rem once its name is cut: its exit and about six characters. The class beside it says the same. */
const SET_CHIP_FLOOR_REM = 7;

/** For the box around the set's chip: it takes what the row has left, up to its whole name. */
export const SET_CHIP_FOLD_CLASS =
  "group-data-[toolbar-folded~=set-name]/map-toolbar:max-w-max group-data-[toolbar-folded~=set-name]/map-toolbar:min-w-0 group-data-[toolbar-folded~=set-name]/map-toolbar:shrink-0 group-data-[toolbar-folded~=set-name]/map-toolbar:grow group-data-[toolbar-folded~=set-name]/map-toolbar:basis-28";

/** The Visited chip folded to its icon and a two-digit count, in rem: its place while nothing but one concept was visited yet. */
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

/** Whole pixels the row asks for. Rounded once: a rounded part would move the sum when the held place becomes a chip. */
export function rowNeedPx(lanePx: number, heldPx: number, chatPx: number): number {
  return Math.ceil(lanePx + heldPx + chatPx);
}

function applyFold(toolbar: HTMLElement, step: number): void {
  toolbar.dataset.toolbarFold = String(step);
  toolbar.dataset.toolbarFolded = TOOLBAR_FOLDS.slice(0, step).join(" ");
}

/** How much the folder's name gives up before it reaches its floor; it shrinks before a later fold is asked. */
function folderSlack(lane: HTMLElement, remPx: number): number {
  const name = lane.querySelector<HTMLElement>('[data-testid="topology-folder-chip"] [data-chip-label]');
  return name ? Math.max(0, name.getBoundingClientRect().width - FOLDER_NAME_FLOOR_REM * remPx) : 0;
}

/** How much the set's chip gives up before it reaches its floor. */
function setSlack(lane: HTMLElement, remPx: number): number {
  const chip = lane.querySelector<HTMLElement>('[data-testid="saved-constellation-active"]');
  return chip ? Math.max(0, chip.getBoundingClientRect().width - SET_CHIP_FLOOR_REM * remPx) : 0;
}

function fitToolbar(toolbar: HTMLElement): void {
  const lane = toolbar.querySelector<HTMLElement>("[data-toolbar-lane]");
  const chat = toolbar.querySelector<HTMLElement>("[data-toolbar-right-column]");
  if (!lane || lane.offsetParent === null) return;
  const room = toolbar.getBoundingClientRect().width;
  const remPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const seat = HISTORY_SEAT_REM * remPx;
  const between = Number.parseFloat(getComputedStyle(toolbar).columnGap) || 0;
  const within = Number.parseFloat(getComputedStyle(lane).columnGap) || 0;
  const history = lane.querySelector('[data-testid="topology-trail-chip-trigger"]');
  // The chips' own box stands in the row while empty, and its gap with it.
  const seatGap = lane.querySelector('[data-testid="topology-status-chip-group"]') ? 0 : within;
  const historyFold = TOOLBAR_FOLDS.indexOf("history-chip");
  const setNameFold = TOOLBAR_FOLDS.indexOf("set-name");
  const needed = (step: number) => {
    applyFold(toolbar, step);
    lane.style.width = "max-content";
    const width = lane.getBoundingClientRect().width - (step >= FOLDER_SHRINKS_FROM ? folderSlack(lane, remPx) : 0) - (step > setNameFold ? setSlack(lane, remPx) : 0);
    // Its place is the same before the first visit and after it, so that visit folds nothing else.
    const heldPx = step > historyFold ? 0 : history ? Math.max(0, seat - history.getBoundingClientRect().width) : seatGap + seat;
    lane.style.width = "";
    const chatWidth = chat ? chat.getBoundingClientRect().width + between : 0;
    return rowNeedPx(width, heldPx, chatWidth);
  };
  applyFold(toolbar, foldFor(Number(toolbar.dataset.toolbarFold ?? 0), needed, room));
}

/** Folds the toolbar by what its pieces measure, before paint, whenever its room or what it holds changes. */
export function useToolbarFold(toolbar: HTMLElement | null): void {
  useLayoutEffect(() => {
    if (!toolbar) return;
    const fit = () => fitToolbar(toolbar);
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
  }, [toolbar]);
}
