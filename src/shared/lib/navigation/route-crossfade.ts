/**
 * Changes the screen without a bare frame. The press asks for the next screen at once, the one on show
 * stands whole until that one can be drawn, and the next takes its place and brightens (opacity only,
 * kept under reduced motion) on the ground both lie on. The fade runs on the
 * live pane (`app/styles/base-motion.css`), never on a picture of it: WebKit on macOS 26.6 keeps each
 * picture a view transition drew for as long as the page lives, 27.5 MB a screen change in a
 * 1728 x 1083 window.
 */

import { useSyncExternalStore } from "react";
import { keepsRoute } from "./nav-destination";
import { screenPathOf, type AppAddress } from "./app-address";
import { hasUnsavedText } from "./unsaved-text";
import { deadline, holdFor } from "@/shared/lib/scheduling/delays";
import { animationFrames } from "@/shared/lib/scheduling/frame-loop";

/**
 * How long the pane may take no press waiting for the next route; a screen's first visit takes about
 * 100 ms. Past it the screen that is there takes presses again, and the late one replaces it with a cut, so
 * a shorter wait would lose the late one its fade.
 */
export const ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS = 900;

export const ROUTE_CROSSFADE_FALLBACK_MS = 180;

/** The longest the fade may take, read from `--motion-base` so this file and the stylesheet cannot drift. */
export function readCrossfadeBudgetMs(
  read: (() => string) | null = typeof document === "undefined"
    ? null
    : () => getComputedStyle(document.documentElement).getPropertyValue("--motion-base"),
): number {
  if (!read) return ROUTE_CROSSFADE_FALLBACK_MS;
  const raw = read().trim();
  const seconds = /^([\d.]+)s$/.exec(raw);
  if (seconds) return Number(seconds[1]) * 1000;
  const milliseconds = /^([\d.]+)ms$/.exec(raw);
  if (milliseconds) return Number(milliseconds[1]);
  return ROUTE_CROSSFADE_FALLBACK_MS;
}

/** Inside the frame, whose ground stands still. */
const PANE_SELECTOR = "[data-app-shell-pane]";
/** On the document element while a crossfade runs; the phase beside it picks the fade. */
const ROUTE_CROSSFADE_CLASS = "route-crossfade";
const PHASE_ATTRIBUTE = "data-route-crossfade";
const ARRIVE_KEYFRAMES = "routePaneArrive";
/** The opacity the running fade starts from, read by its keyframes. */
const FADE_FROM_PROPERTY = "--route-crossfade-from";
/** The opacity an arriving screen is first drawn at: seen in its first frame, so that none is bare. */
export const ROUTE_CROSSFADE_FLOOR = 0.3;

interface Crossfade {
  phase: "leaving" | "arriving";
  /** The screen's path, as the caller named it. */
  href: string;
  pane: HTMLElement;
  /** Detaches what the current phase waits on. */
  stopWaiting: () => void;
}

let current: Crossfade | null = null;
/** The pathname of the screen on show; history may already name the next one. */
let committedPathname: string | null = null;
const listeners = new Set<() => void>();

function announce(): void {
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.toggle(ROUTE_CROSSFADE_CLASS, current !== null);
    if (current === null) root.removeAttribute(PHASE_ATTRIBUTE);
    else root.setAttribute(PHASE_ATTRIBUTE, current.phase);
  }
  for (const listener of listeners) listener();
}

/** Enters `phase` from `from`, the opacity on show unless told: a press while a screen still brightens never jumps it. */
function enter(crossfade: Crossfade, phase: Crossfade["phase"], from = Number(getComputedStyle(crossfade.pane).opacity || 1)): void {
  crossfade.stopWaiting();
  // At the root, for what stands outside the pane and fades with it.
  document.documentElement.style.setProperty(FADE_FROM_PROPERTY, String(from));
  crossfade.phase = phase;
  announce();
}

function end(): void {
  current?.stopWaiting();
  if (typeof document !== "undefined") document.documentElement.style.removeProperty(FADE_FROM_PROPERTY);
  current = null;
  announce();
}

/**
 * Ends with its fade, or at the bound: a starved or stopped animation ends nothing. The bound counts from
 * the first frame, where the fade begins: counted from the commit, a screen slow to draw was cut in.
 */
function arrive(crossfade: Crossfade, from?: number): void {
  enter(crossfade, "arriving", from);
  const settle = () => {
    if (current === crossfade) end();
  };
  const onEnd = (event: AnimationEvent) => {
    // What ran before this one may end in the frame that starts it.
    if (event.target === crossfade.pane && event.animationName === ARRIVE_KEYFRAMES) settle();
  };
  // A window that draws no frame ends it too.
  let endWaiting = deadline(settle, ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS);
  const firstFrame = animationFrames.request(() => {
    endWaiting();
    endWaiting = holdFor(settle, readCrossfadeBudgetMs());
  });
  crossfade.pane.addEventListener("animationend", onEnd);
  crossfade.stopWaiting = () => {
    animationFrames.cancel(firstFrame);
    endWaiting();
    crossfade.pane.removeEventListener("animationend", onEnd);
  };
}

/** Asks for the screen, whose commit brings the pane in (`settleRouteCrossfade`). */
function changeRoute(crossfade: Crossfade, navigate: () => void): void {
  crossfade.stopWaiting();
  crossfade.stopWaiting = deadline(() => {
    if (current === crossfade) arrive(crossfade);
  }, ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS);
  navigate();
  // The screen on show is the one asked for, so no commit follows: a press back, or one another
  // navigation answered meanwhile.
  const onShow = committedPathname !== null && keepsRoute(crossfade.href, committedPathname);
  if (onShow && current === crossfade && crossfade.phase === "leaving") arrive(crossfade);
}

/**
 * Runs `navigate`, a client-side navigation to `target`, at once, with the pane's crossfade when
 * `target` leaves the current route: a query or hash change keeps the screen. A press while a screen
 * is on its way replaces the one before it. `target` is the address, or the path a link already
 * wrote out.
 */
export function navigateWithCrossfade(
  target: AppAddress | string,
  navigate: () => void,
  options?: { /** The pathname on screen, for tests; the document's location otherwise. */ currentPathname?: string },
): "crossfade" | "direct" {
  const pane = typeof document === "undefined" ? null : document.querySelector<HTMLElement>(PANE_SELECTOR);
  const href = typeof target === "string" ? target : screenPathOf(target);
  // The leave question stands over the text it asks about, which takes presses until the answer.
  if (hasUnsavedText()) {
    dropRouteCrossfade();
    navigate();
    return "direct";
  }
  // A hidden page draws no frame, so a fade would only wait for one.
  if (!pane || document.hidden) {
    if (current) end();
    navigate();
    return "direct";
  }
  const running = current?.pane === pane ? current : null;
  if (keepsRoute(href, options?.currentPathname ?? committedPathname ?? window.location.pathname)) {
    // Staying drops the departure.
    if (running?.phase === "leaving") arrive(running);
    navigate();
    return "direct";
  }
  if (running?.phase === "leaving") {
    running.href = href;
    announce();
    changeRoute(running, navigate);
    return "crossfade";
  }
  current?.stopWaiting();
  const crossfade: Crossfade = { phase: "leaving", href, pane, stopWaiting: () => undefined };
  current = crossfade;
  enter(crossfade, "leaving");
  changeRoute(crossfade, navigate);
  return "crossfade";
}

/** A press that leaves by another way, or not at all: the pane takes presses again until that way takes it. */
export function dropRouteCrossfade(): void {
  if (current?.phase === "leaving") arrive(current);
}

/** The screen at `pathname` is committed and not painted yet: the shell calls this on every pathname change. */
export function settleRouteCrossfade(pathname: string): void {
  committedPathname = pathname;
  if (current?.phase === "leaving") arrive(current, ROUTE_CROSSFADE_FLOOR);
}

/** Whether a route crossfade is on screen: a surface that would cover the pane waits for it to end. */
export function isRouteCrossfadeRunning(): boolean {
  return current !== null;
}

/** The path of the screen a running crossfade leads to, until that screen is on. */
export function readCrossfadeTarget(): string | null {
  return current === null || current.phase === "arriving" ? null : current.href;
}

export function subscribeRouteCrossfade(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `readCrossfadeTarget` for a surface that marks the destination from the press on. */
export function useCrossfadeTarget(): string | null {
  return useSyncExternalStore(subscribeRouteCrossfade, readCrossfadeTarget, () => null);
}
