import { createBrowserHistory } from "@tanstack/react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHistoryWriteGuard, HISTORY_WRITE_BUDGET } from "./history-write-guard";

/** One task later: the router's history writes the window in a microtask, a loop between two writers answers in the next task. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("history write guard", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stays under WebKit's 100-per-10s limit and reports a runaway once", () => {
    const refused: number[] = [];
    const guard = createHistoryWriteGuard(HISTORY_WRITE_BUDGET, 10_000, (n) => refused.push(n));
    let allowed = 0;
    for (let i = 0; i < 500; i += 1) if (guard.allow(i * 10)) allowed += 1;
    expect(allowed).toBe(HISTORY_WRITE_BUDGET);
    expect(HISTORY_WRITE_BUDGET).toBeLessThan(100);
    expect(refused).toEqual([HISTORY_WRITE_BUDGET]);
  });

  it("lets writes through again once the window has passed", () => {
    const guard = createHistoryWriteGuard(3, 1_000);
    expect([0, 1, 2, 3].map((t) => guard.allow(t))).toEqual([true, true, true, false]);
    expect(guard.allow(1_001)).toBe(true);
  });

  /**
   * The router's history folds the writes of one task into one browser call, so a burst inside one
   * event never reaches WebKit's limit. Two writers answering each other write once per task, which
   * that folding cannot catch: without the budget the same loop reaches the browser past 100 times.
   */
  it("still stops a loop across tasks that the router's own batching lets through", async () => {
    vi.resetModules();
    const { currentAddress, guardedHistoryWrite, setRouterHistory } = await import("./history-write-guard");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const history = createBrowserHistory();
    const writes = vi.spyOn(window.history, "replaceState");
    try {
      for (let i = 0; i < 150; i += 1) history.replace(`/en/topology/?burst=${i}`);
      await nextTask();
      expect(writes).toHaveBeenCalledTimes(1);

      writes.mockClear();
      for (let i = 0; i < 150; i += 1) {
        history.replace(`/en/topology/?loop=${i}`);
        await nextTask();
      }
      expect(writes.mock.calls.length).toBeGreaterThan(100);

      writes.mockClear();
      setRouterHistory(history);
      for (let i = 0; i < 150; i += 1) {
        guardedHistoryWrite("replace", `/en/topology/?guarded=${i}`);
        await nextTask();
      }
      expect(writes).toHaveBeenCalledTimes(HISTORY_WRITE_BUDGET);
      expect(currentAddress().search).toBe(`?guarded=${HISTORY_WRITE_BUDGET - 1}`);
    } finally {
      setRouterHistory(null);
      history.destroy();
    }
  });

  it("hands a write to the router's history as a path, which names it before the window does", async () => {
    vi.resetModules();
    const { currentAddress, guardedHistoryWrite, setRouterHistory } = await import("./history-write-guard");
    const history = createBrowserHistory();
    setRouterHistory(history);
    try {
      // `URL.toString()` gives the absolute form; the router takes a path.
      guardedHistoryWrite("replace", new URL("/ko/library/?slug=a%20b#h", window.location.href).toString());
      expect(currentAddress()).toEqual({ pathname: "/ko/library/", search: "?slug=a%20b", hash: "#h" });
      await nextTask();
      expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe("/ko/library/?slug=a%20b#h");
    } finally {
      setRouterHistory(null);
      history.destroy();
    }
  });
});
