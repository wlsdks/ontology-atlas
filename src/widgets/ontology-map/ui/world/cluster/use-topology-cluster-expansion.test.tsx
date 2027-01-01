import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("../../../tokens/topology-read-tokens", () => ({ readOntologyMapTokensOrNull: () => ({ overviewEntryRatio: 1, cameraDampingDefault: 1, cameraSpringAngFreqTransition: 1 }) }));
vi.mock("../../camera/target/focus-fit", () => ({ computeClusterFitTarget: () => ({ tx: 9, ty: 9, tscale: 3 }) }));

import { useTopologyClusterExpansion } from "./use-topology-cluster-expansion";

const ref = <T,>(current: T) => ({ current });
type Shown = { expandedParents: ReadonlySet<string>; recentLensIds: ReadonlySet<string> | null };

it("the recent lens opens its concepts' parents without moving the map, and a parent the person opens still does", () => {
  const beginCameraTween = vi.fn();
  const none = new Set<string>();
  const deps = {
    previousExpandedParentsRef: ref(none), expandedParentsRef: ref(none), lastActiveMsRef: ref(0),
    worldRef: ref({ childrenByParent: new Map(), nodeById: new Map(), neighborMap: new Map() }), viewportRef: ref({ width: 900, height: 600, dpr: 1 }),
    hasInitializedRef: ref(true), overviewScaleRef: ref(1), cameraTokens: <T,>(tokens: T) => tokens, dampingRef: ref(1),
    cameraTargetRef: ref({ tx: 0, ty: 0, tscale: 1 }), userDrivenCameraRef: ref(true), cameraAngularFreqRef: ref(null),
    beginCameraTween, domeRuntimeRef: ref(null), mapLensKindRef: ref("recent"),
  } as unknown as Omit<Parameters<typeof useTopologyClusterExpansion>[0], keyof Shown>;
  const view = renderHook((shown: Shown) => useTopologyClusterExpansion({ ...deps, ...shown }), { initialProps: { expandedParents: none, recentLensIds: null } as Shown });
  view.rerender({ expandedParents: new Set(["domain:order"]), recentLensIds: new Set(["capability:pay"]) });
  expect(beginCameraTween).not.toHaveBeenCalled();
  view.rerender({ expandedParents: new Set(["domain:order", "domain:stock"]), recentLensIds: new Set(["capability:pay"]) });
  expect(beginCameraTween).toHaveBeenCalledOnce();
});
