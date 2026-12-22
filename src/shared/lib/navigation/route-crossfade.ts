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
import { hasUnsavedText } from "./unsaved-text";
import { deadline, holdFor } from "@/shared/lib/scheduling/delays";

/**
 * How long the pane may stand empty waiting for the next route; a screen's first visit takes about
 * 100 ms. Past it the screen that was there comes back, and the late one replaces it with a cut, so
 * a shorter wait would turn one crossfade into two changes.
 */
export const ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS = 900;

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
const FADE_KEYFRAMES = { leaving: "routePaneLeave", arriving: "routePaneArrive" } as const;
/** The opacity the running fade starts from, read by its keyframes. */
const FADE_FROM_PROPERTY = "--route-crossfade-from";

interface Crossfade {
  phase: "leaving" | "empty" | "arriving";
  /** The screen's path, as the caller named it. */
  href: string;
  navigate: () => void;
  pane: HTMLElement;
  /** The fade out ran to its end, so the pane shows nothing. */
  bare: boolean;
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
    else root.setAttribute(PHASE_ATTRIBUTE, current.phase === "arriving" ? "arriving" : "leaving");
  }
  for (const listener of listeners) listener();
}

/**
 * Fades the pane from the opacity on show, so a press during one fade turns it round instead of
 * jumping it to an end. `then` runs once, when the fade ends or at the bound: a starved or stopped
 * animation ends nothing.
 */
function fade(crossfade: Crossfade, phase: "leaving" | "arriving", then: () => void): void {
  crossfade.stopWaiting();
  const from = crossfade.bare ? "0" : getComputedStyle(crossfade.pane).opacity;
  crossfade.pane.style.setProperty(FADE_FROM_PROPERTY, from);
  crossfade.phase = phase;
  crossfade.bare = false;
  announce();
  const settle = () => {
    crossfade.stopWaiting();
    if (current === crossfade) then();
  };
  const onEnd = (event: AnimationEvent) => {
    // The fade before this one may end in the frame that starts it.
    if (event.target !== crossfade.pane || event.animationName !== FADE_KEYFRAMES[phase]) return;
    crossfade.bare = phase === "leaving";
    settle();
  };
  const timer = holdFor(settle, readCrossfadeBudgetMs());
  crossfade.pane.addEventListener("animationend", onEnd);
  crossfade.stopWaiting = () => {
    timer();
    crossfade.pane.removeEventListener("animationend", onEnd);
  };
}

function end(): void {
  current?.stopWaiting();
  current?.pane.style.removeProperty(FADE_FROM_PROPERTY);
  current = null;
  announce();
}

function arrive(crossfade: Crossfade): void {
  fade(crossfade, "arriving", end);
}

function changeRoute(crossfade: Crossfade): void {
  crossfade.stopWaiting();
  crossfade.phase = "empty";
  announce();
  const timer = deadline(() => {
    if (current === crossfade && crossfade.phase === "empty") arrive(crossfade);
  }, ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS);
  crossfade.stopWaiting = () => timer();
  const { href, navigate } = crossfade;
  navigate();
  // The screen on show is the one asked for, so no commit follows: a press back, or one another
  // navigation answered during the fade.
  const onShow = committedPathname !== null && keepsRoute(href, committedPathname);
  if (onShow && current === crossfade && crossfade.phase === "empty") arrive(crossfade);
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
  // The leave question stands over the text it asks about, so the pane stays until the answer.
  if (hasUnsavedText()) {
    dropRouteCrossfade();
    navigate();
    return "direct";
  }
  // A hidden page draws no frame, so a fade would only delay the navigation.
  if (!pane || document.hidden) {
    if (current) end();
    navigate();
    return "direct";
  }
  const running = current?.pane === pane ? current : null;
  if (keepsRoute(href, options?.currentPathname ?? window.location.pathname)) {
    // Staying drops the departure: the pane turns back from where it stands.
    if (running?.phase === "leaving") arrive(running);
    navigate();
    return "direct";
  }
  if (running && running.phase !== "arriving") {
    running.href = href;
    running.navigate = navigate;
    if (running.phase === "empty") changeRoute(running);
    else announce();
    return "crossfade";
  }
  current?.stopWaiting();
  const crossfade: Crossfade = { phase: "leaving", href, navigate, pane, bare: false, stopWaiting: () => undefined };
  current = crossfade;
  fade(crossfade, "leaving", () => changeRoute(crossfade));
  return "crossfade";
}

/** A press that leaves by another way: the screen a fade out was leading to is not opened after it. */
export function dropRouteCrossfade(): void {
  if (current?.phase === "leaving") arrive(current);
}

/** The screen at `pathname` is committed and not painted yet: the shell calls this on every pathname change. */
export function settleRouteCrossfade(pathname: string): void {
  committedPathname = pathname;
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
