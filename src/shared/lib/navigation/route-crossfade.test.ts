import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  dropRouteCrossfade,
  isRouteCrossfadeRunning,
  navigateWithCrossfade,
  readCrossfadeBudgetMs,
  readCrossfadeTarget,
  ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS,
  ROUTE_CROSSFADE_FALLBACK_MS,
  ROUTE_CROSSFADE_FLOOR,
  settleRouteCrossfade,
  subscribeRouteCrossfade,
} from "./route-crossfade";
import { useUnsavedText } from "./unsaved-text";

const FROM = { currentPathname: "/en/topology/" };
const root = document.documentElement;
const phase = () => root.getAttribute("data-route-crossfade");
let pane: HTMLElement;

/** The arriving pane's fade ended, as the browser reports it. */
function endFade(target: HTMLElement = pane, animationName = "routePaneArrive"): void {
  target.dispatchEvent(Object.assign(new Event("animationend", { bubbles: true }), { animationName }));
}
/** The opacity the running phase starts from. */
const fadeFrom = () => root.style.getPropertyValue("--route-crossfade-from");

beforeEach(() => {
  vi.useFakeTimers();
  settleRouteCrossfade("/topology");
  pane = document.createElement("div");
  pane.setAttribute("data-app-shell-pane", "");
  document.body.append(pane);
});

afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  expect(isRouteCrossfadeRunning(), "a crossfade outlived its test").toBe(false);
  expect(root.className).toBe("");
  expect(fadeFrom(), "a finished crossfade left its start value").toBe("");
});

describe("route crossfade — the pane stands until the next screen takes its place", () => {
  it("asks for the route at the press, keeps the pane whole, and brightens the next one from its first frame", () => {
    const navigate = vi.fn();
    expect(navigateWithCrossfade("/architecture/", navigate, FROM)).toBe("crossfade");
    expect(navigate).toHaveBeenCalledTimes(1);
    expect([phase(), fadeFrom()]).toEqual(["leaving", "1"]);
    expect(root.classList.contains("route-crossfade")).toBe(true);

    settleRouteCrossfade("/architecture");
    expect([phase(), fadeFrom()]).toEqual(["arriving", String(ROUTE_CROSSFADE_FLOOR)]);
    expect(ROUTE_CROSSFADE_FLOOR, "the first frame of the next screen is bare").toBeGreaterThan(0);
    endFade();
    expect(phase()).toBeNull();
    expect(isRouteCrossfadeRunning()).toBe(false);
  });

  it("lets go of the pane when another way of leaving takes over", () => {
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    dropRouteCrossfade();
    expect([phase(), fadeFrom()]).toEqual(["arriving", "1"]);
    expect(readCrossfadeTarget()).toBeNull();
    endFade();
    expect(isRouteCrossfadeRunning()).toBe(false);
  });

  it("holds nothing while a move would drop unsaved text, whose question stands over that text", () => {
    const { unmount } = renderHook(() => useUnsavedText(true));
    const navigate = vi.fn();
    expect(navigateWithCrossfade("/architecture/", navigate, FROM)).toBe("direct");
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(phase()).toBeNull();
    unmount();
  });

  it("ignores a fade that ends inside the pane", () => {
    const child = pane.appendChild(document.createElement("div"));
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    settleRouteCrossfade("/architecture");
    endFade(child);
    expect(isRouteCrossfadeRunning()).toBe(true);
  });

  it("does not wait for a fade that never ends", () => {
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    settleRouteCrossfade("/architecture");
    vi.advanceTimersToNextFrame();
    vi.advanceTimersByTime(ROUTE_CROSSFADE_FALLBACK_MS);
    expect(isRouteCrossfadeRunning()).toBe(false);
  });

  it("counts the fade from the first frame, so a screen that is slow to draw is not cut in", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback));
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    settleRouteCrossfade("/architecture");
    vi.advanceTimersByTime(ROUTE_CROSSFADE_FALLBACK_MS * 2);
    expect(phase()).toBe("arriving");
    frames.forEach((frame) => frame(0));
    vi.advanceTimersByTime(ROUTE_CROSSFADE_FALLBACK_MS);
    expect(phase()).toBeNull();
  });

  it("ends where the window draws no frame", () => {
    vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    settleRouteCrossfade("/architecture");
    vi.advanceTimersByTime(ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS);
    expect(isRouteCrossfadeRunning()).toBe(false);
  });

  it("gives the screen its presses back when the route never commits, soon enough not to read as a frozen app", () => {
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    vi.advanceTimersByTime(ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS);
    expect([phase(), fadeFrom()]).toEqual(["arriving", "1"]);
    expect(ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS).toBeLessThan(1_000);
  });

  it("does not wait for a commit when the screen asked for is the one on show", () => {
    settleRouteCrossfade("/architecture");
    const navigate = vi.fn();
    navigateWithCrossfade("/architecture/", navigate, FROM);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(phase()).toBe("arriving");
  });

  it("captures no picture of the pane", () => {
    const start = vi.fn();
    Object.defineProperty(document, "startViewTransition", { value: start, configurable: true });
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    settleRouteCrossfade("/architecture");
    endFade();
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    expect(start).not.toHaveBeenCalled();
  });
});

describe("route crossfade — a second press", () => {
  it("takes the first one's place at once, and waits its own time for its screen", () => {
    const second = vi.fn();
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    vi.advanceTimersByTime(ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS - 1);
    navigateWithCrossfade("/library/", second, FROM);
    expect(second).toHaveBeenCalledTimes(1);
    expect(readCrossfadeTarget()).toBe("/library/");
    vi.advanceTimersByTime(ROUTE_CROSSFADE_COMMIT_TIMEOUT_MS - 1);
    expect(phase()).toBe("leaving");
    settleRouteCrossfade("/library");
    expect(phase()).toBe("arriving");
  });

  it("back to the screen on show ends the wait", () => {
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    const back = vi.fn();
    navigateWithCrossfade("/topology/", back, { currentPathname: "/en/architecture/" });
    expect(back).toHaveBeenCalledTimes(1);
    expect(phase()).toBe("arriving");
  });

  it("that keeps the route drops the first", () => {
    const second = vi.fn();
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    expect(navigateWithCrossfade("/topology/?focus=main", second, FROM)).toBe("direct");
    expect(second).toHaveBeenCalledTimes(1);
    expect(readCrossfadeTarget()).toBeNull();
  });

  it("while a screen still brightens goes on from the opacity on show", () => {
    navigateWithCrossfade("/architecture/", () => undefined, FROM);
    settleRouteCrossfade("/architecture");
    pane.style.opacity = "0.6";
    navigateWithCrossfade("/library/", () => undefined, { currentPathname: "/en/architecture/" });
    expect([phase(), fadeFrom()]).toEqual(["leaving", "0.6"]);
    endFade();
    expect(phase(), "the end of the fade it interrupted cut the wait short").toBe("leaving");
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
    settleRouteCrossfade("/architecture");
    expect(isRouteCrossfadeRunning()).toBe(true);
    endFade();
    unsubscribe();
    expect(seen[0]).toBe("/architecture/");
    expect(seen.at(-1)).toBeNull();
  });

  it("settling with no crossfade does nothing", () => {
    settleRouteCrossfade("/architecture");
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
