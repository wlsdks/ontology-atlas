/**
 * Crossfades a route change (opacity only, kept under reduced motion): the pane on screen fades out,
 * the route changes while the pane is empty, and the arriving screen fades in. The fades run on the
 * live pane (`app/styles/base-motion.css`), never on a picture of it: WebKit on macOS 26.6 keeps each
 * picture a view transition drew for as long as the page lives, 27.5 MB a screen change in a
 * 1728 x 1083 window.
 */

import { useSyncExternalStore } from "react";
import { keepsRoute } from "./nav-destination";
import { screenPathOf, type AppAddress } from "./app-address";

/**
 * How long the pane may stand empty waiting for the next route. Longer than a cold screen takes to
 * commit (65 ms measured); past it the screen that was there comes back.
 */
export const ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS = 400;

export const ROUTE_CROSSFADE_FALLBACK_MS = 180;

/** The whole crossfade's time, read from `--motion-base` so this file and the stylesheet cannot drift. */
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

const PANE_FRAME_SELECTOR = "[data-app-shell-pane-frame]";
/** On the document element while a crossfade runs; the phase beside it picks the fade. */
const ROUTE_CROSSFADE_CLASS = "route-crossfade";
const PHASE_ATTRIBUTE = "data-route-crossfade";

interface Crossfade {
  phase: "leaving" | "empty" | "arriving";
  /** The screen's path, as the caller named it. */
  href: string;
  navigate: () => void;
  pane: HTMLElement;
  /** Detaches what the current phase waits on. */
  stopWaiting: () => void;
}

let current: Crossfade | null = null;
const listeners = new Set<() => void>();

function announce(): void {
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.toggle(ROUTE_CROSSFADE_CLASS, current !== null);
    if (current === null) root.removeAttribute(PHASE_ATTRIBUTE);
    else root.setAttribute(PHASE_ATTRIBUTE, current.phase === "arriving" ? "arriving" : "leaving");
  }
  for (const listener of listeners) listener();
}

/** Runs `then` once, when the pane's fade ends or at the bound: a starved or stopped animation ends nothing. */
function afterFade(crossfade: Crossfade, then: () => void): void {
  const settle = () => {
    crossfade.stopWaiting();
    if (current === crossfade) then();
  };
  const onEnd = (event: Event) => {
    if (event.target === crossfade.pane) settle();
  };
  const timer = setTimeout(settle, readCrossfadeBudgetMs());
  crossfade.pane.addEventListener("animationend", onEnd);
  crossfade.stopWaiting = () => {
    clearTimeout(timer);
    crossfade.pane.removeEventListener("animationend", onEnd);
  };
}

function end(): void {
  current?.stopWaiting();
  current = null;
  announce();
}

function arrive(crossfade: Crossfade): void {
  crossfade.stopWaiting();
  crossfade.phase = "arriving";
  announce();
  afterFade(crossfade, end);
}

function changeRoute(crossfade: Crossfade): void {
  crossfade.phase = "empty";
  announce();
  const timer = setTimeout(() => {
    if (current === crossfade && crossfade.phase === "empty") arrive(crossfade);
  }, ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS);
  crossfade.stopWaiting = () => clearTimeout(timer);
  const { href, navigate } = crossfade;
  // Another navigation may have reached the route during the fade; then no commit follows.
  const alreadyThere = keepsRoute(href, window.location.pathname);
  navigate();
  if (alreadyThere && current === crossfade && crossfade.phase === "empty") arrive(crossfade);
}

/**
 * Runs `navigate`, a client-side navigation to `target`, inside the pane's crossfade when `target`
 * leaves the current route, and at once otherwise: a query or hash change keeps the screen. A press
 * during the fade out replaces the one before it. `target` is the address, or the path a link
 * already wrote out.
 */
export function navigateWithCrossfade(
  target: AppAddress | string,
  navigate: () => void,
  options?: { /** The pathname on screen, for tests; the document's location otherwise. */ currentPathname?: string },
): "crossfade" | "direct" {
  const pane = typeof document === "undefined" ? null : document.querySelector<HTMLElement>(PANE_FRAME_SELECTOR);
  const href = typeof target === "string" ? target : screenPathOf(target);
  // A hidden page draws no frame, so a fade would only delay the navigation.
  if (!pane || document.hidden || keepsRoute(href, options?.currentPathname ?? window.location.pathname)) {
    if (current) end();
    navigate();
    return "direct";
  }
  if (current?.phase === "leaving" && current.pane === pane) {
    current.href = href;
    current.navigate = navigate;
    announce();
    return "crossfade";
  }
  const emptied = current?.phase === "empty" && current.pane === pane;
  current?.stopWaiting();
  const crossfade: Crossfade = { phase: "leaving", href, navigate, pane, stopWaiting: () => undefined };
  current = crossfade;
  if (emptied) {
    changeRoute(crossfade);
    return "crossfade";
  }
  announce();
  afterFade(crossfade, () => changeRoute(crossfade));
  return "crossfade";
}

/** The committed route's screen exists and is not painted yet: the shell calls this on every pathname change. */
export function settleRouteCrossfade(): void {
  if (current?.phase === "empty") arrive(current);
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
