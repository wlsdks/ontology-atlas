// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useTopologyMapInstrumentation } from "@/widgets/ontology-map/ui/loop/use-topology-map-instrumentation";

/**
 * `window.__atlasMap` is how automation reads the map from outside. It must exist only under the
 * `e2e` query, and leave with the map: without the gate the diagnostic window becomes product
 * surface for every user. The accessors themselves are exercised by the e2e specs that call them.
 */
type Sources = Parameters<typeof useTopologyMapInstrumentation>[0];

/** Every ref the hook reads, empty: the accessors are lazy, so mounting reads none of them. */
const emptyRefs = () => new Proxy({}, { get: () => ({ current: null }) });
const sources = (): Sources =>
  ({ scene: emptyRefs(), interaction: emptyRefs(), activity: emptyRefs(), lens: emptyRefs() }) as unknown as Sources;

const atlasMap = () => (window as unknown as { __atlasMap?: unknown }).__atlasMap;

describe("map inspection hook (window.__atlasMap)", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("attaches under the e2e query and leaves on unmount", () => {
    window.history.replaceState(null, "", "/?e2e=1");
    const view = renderHook(() => useTopologyMapInstrumentation(sources()));
    expect(atlasMap()).toBeDefined();
    view.unmount();
    expect(atlasMap()).toBeUndefined();
  });

  it("never attaches without the e2e query", () => {
    const view = renderHook(() => useTopologyMapInstrumentation(sources()));
    expect(atlasMap()).toBeUndefined();
    view.unmount();
  });
});
