import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isRouteCrossfadeRunning,
  navigateWithCrossfade,
  readCrossfadeBudgetMs,
  readCrossfadeTarget,
  ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS,
  ROUTE_CROSSFADE_FALLBACK_MS,
  settleRouteCrossfade,
  subscribeRouteCrossfade,
} from "./route-crossfade";

const FROM = { currentPathname: "/en/topology/" };
const root = document.documentElement;
const phase = () => root.getAttribute("data-route-crossfade");
let pane: HTMLElement;

/** The pane's own fade ended, as the browser reports it. */
function endFade(target: HTMLElement = pane): void {
  target.dispatchEvent(new Event("animationend", { bubbles: true }));
}

beforeEach(() => {
  vi.useFakeTimers();
  pane = document.createElement("div");
  pane.setAttribute("data-app-shell-pane-frame", "");
  document.body.append(pane);
});

afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  expect(isRouteCrossfadeRunning(), "a crossfade outlived its test").toBe(false);
  expect(root.className).toBe("");
});

describe("route crossfade — the pane leaves, the route changes, the next pane arrives", () => {
  it("changes the route only once the leaving pane has faded, and shows the next one after its commit", () => {
    const navigate = vi.fn();
    expect(navigateWithCrossfade("/architecture/", navigate, FROM)).toBe("crossfade");
    expect(phase()).toBe("leaving");
    expect(root.classList.contains("route-crossfade")).toBe(true);
    expect(navigate, "the route changed under a pane still on screen").not.toHaveBeenCalled();

    endFade();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(phase(), "the pane stays empty until the next route commits").toBe("leaving");

    settleRouteCrossfade();
    expect(phase()).toBe("arriving");
    endFade();
    expect(phase()).toBeNull();
    expect(isRouteCrossfadeRunning()).toBe(false);
  });

  it("ignores a fade that ends inside the pane", () => {
    const navigate = vi.fn();
    const child = pane.appendChild(document.createElement("div"));
    navigateWithCrossfade("/architecture/", navigate, FROM);
    endFade(child);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("does not wait for a fade that never ends: one crossfade budget bounds each half", () => {
    const navigate = vi.fn();
    navigateWithCrossfade("/architecture/", navigate, FROM);
    vi.advanceTimersByTime(ROUTE_CROSSFADE_FALLBACK_MS);
    expect(navigate).toHaveBeenCalledTimes(1);
    settleRouteCrossfade();
    vi.advanceTimersByTime(ROUTE_CROSSFADE_FALLBACK_MS);
    expect(isRouteCrossfadeRunning()).toBe(false);
  });

  it("brings the screen back when the route never commits, soon enough not to read as a frozen app", () => {
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    endFade();
    vi.advanceTimersByTime(ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS);
    expect(phase()).toBe("arriving");
    expect(ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS).toBeLessThan(500);
  });

  it("does not wait for a commit when the route was reached during the fade", () => {
    const navigate = vi.fn();
    navigateWithCrossfade(window.location.pathname, navigate, FROM);
    endFade();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(phase()).toBe("arriving");
  });

  it("captures no picture of the pane", () => {
    const start = vi.fn();
    Object.defineProperty(document, "startViewTransition", { value: start, configurable: true });
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    endFade();
    settleRouteCrossfade();
    endFade();
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    expect(start).not.toHaveBeenCalled();
  });
});

describe("route crossfade — a second press", () => {
  it("replaces the first while the pane still fades, without starting the fade again", () => {
    const first = vi.fn();
    const second = vi.fn();
    navigateWithCrossfade("/architecture/", first, FROM);
    navigateWithCrossfade("/library/", second, FROM);
    expect(readCrossfadeTarget()).toBe("/library/");
    endFade();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(isRouteCrossfadeRunning()).toBe(true);
  });

  it("runs at once while the pane is empty, and the pane arrives once", () => {
    const second = vi.fn();
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    endFade();
    navigateWithCrossfade("/library/", second, FROM);
    expect(second).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS - 1);
    expect(phase()).toBe("leaving");
    settleRouteCrossfade();
    expect(phase()).toBe("arriving");
  });

  it("that keeps the route ends the crossfade and drops the first", () => {
    const first = vi.fn();
    const second = vi.fn();
    navigateWithCrossfade("/architecture/", first, FROM);
    expect(navigateWithCrossfade("/topology/?focus=main", second, FROM)).toBe("direct");
    expect(second).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(first).not.toHaveBeenCalled();
  });
});

describe("route crossfade — where it does not run", () => {
  it("navigates at once when the target keeps the route", () => {
    const navigate = vi.fn();
    expect(navigateWithCrossfade("/topology/?focus=main", navigate, FROM)).toBe("direct");
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(isRouteCrossfadeRunning()).toBe(false);
  });

  it("navigates at once with no pane to fade, and on a hidden page", () => {
    const navigate = vi.fn();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    expect(navigateWithCrossfade("/architecture/", navigate, FROM)).toBe("direct");
    vi.restoreAllMocks();
    pane.remove();
    expect(navigateWithCrossfade("/architecture/", navigate, FROM)).toBe("direct");
    expect(navigate).toHaveBeenCalledTimes(2);
  });
});

describe("route crossfade — what the rest of the app reads", () => {
  it("names the destination until its screen is on, and tells subscribers at both ends", () => {
    const seen: (string | null)[] = [];
    const unsubscribe = subscribeRouteCrossfade(() => seen.push(readCrossfadeTarget()));
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    expect(isRouteCrossfadeRunning()).toBe(true);
    expect(readCrossfadeTarget()).toBe("/architecture/");
    endFade();
    settleRouteCrossfade();
    expect(isRouteCrossfadeRunning()).toBe(true);
    endFade();
    unsubscribe();
    expect(seen[0]).toBe("/architecture/");
    expect(seen.at(-1)).toBeNull();
  });

  it("settling with no crossfade does nothing", () => {
    settleRouteCrossfade();
    expect(phase()).toBeNull();
  });
});

describe("the crossfade budget is the stylesheet's own number", () => {
  it("reads seconds and milliseconds alike", () => {
    expect(readCrossfadeBudgetMs(() => "0.18s")).toBe(180);
    expect(readCrossfadeBudgetMs(() => " 220ms")).toBe(220);
  });

  it("falls back to the shipped number rather than to zero", () => {
    expect(readCrossfadeBudgetMs(() => "")).toBe(ROUTE_CROSSFADE_FALLBACK_MS);
    expect(readCrossfadeBudgetMs(null)).toBe(ROUTE_CROSSFADE_FALLBACK_MS);
  });
});
