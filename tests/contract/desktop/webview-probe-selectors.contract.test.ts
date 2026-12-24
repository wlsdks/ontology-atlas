import { describe, expect, it } from "vitest";

import { collectProbeSelectors, findDeadSelectors, readProbeSources } from "../lib/probe-selectors";

/**
 * Every control the WebView drivers ask for must exist in `src/` or `app/`: deleting UI does not
 * delete its probe, and a gate whose target is gone rots silently. Runs without an installed app.
 */
describe("WebView probe selectors contract", () => {
  it("every testid a driver looks for, in a query or by name, points at live UI", () => {
    const selectors = collectProbeSelectors(readProbeSources(process.cwd()));
    expect(selectors.length, "the parser found no selectors, so nothing was checked").toBeGreaterThan(10);
    expect(findDeadSelectors(selectors, process.cwd()), "remove the probe together with the control it asks for").toEqual([]);
  });
});
