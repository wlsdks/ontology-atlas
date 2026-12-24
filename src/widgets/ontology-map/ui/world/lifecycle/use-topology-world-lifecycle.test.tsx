import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DialLabels } from "../../../dial/dial-shapes";
import { dialPlacementOf } from "../../../dial/placement";
import type { RunningLayout } from "../../../flat-graph/running-layout";
import { isTierAssembling, stepTierAssembly } from "../../../morph/tier-assembly";
import type { FlatPlacedStore } from "../../loop/topology-loop-contract";
import type { TopologyWorld } from "../topology-world";
import type { OntologyMapTokens } from "../../../tokens/read-map-tokens";
import { computeOverviewCameraTarget, overviewEntryArea } from "../../camera/target/fit-targets";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import type { FlatLayoutRequest, FlatLayoutSource } from "@/shared/lib/open-vault/flat-layout-client";
import type { FlatLayoutReply } from "@/shared/lib/open-vault/flat-layout-wire";
import { useTopologyWorldLifecycle, type ArrangeFailure } from "./use-topology-world-lifecycle";
import { isLeaving } from "./project-exit";
import { isWorldBuilding } from "./world-swap";

const builds = vi.hoisted(() => ({
  worlds: new Map<unknown, unknown>(),
  /** Concepts whose world waits for a Flat layout. */
  laidOut: new Set<unknown>(),
  pending: [] as (() => void)[],
  dialInputs: [] as unknown[],
  /** The dial model each build places, when a test reads a folder through the placement. */
  dialModel: null as unknown,
}));
const MAP_TOKENS = vi.hoisted(() => ({
  hysteresisPx: 4, cameraSpringAngFreqTransition: 1, overviewEntryRatio: 0.9,
  safeInsetLeft: 40, safeInsetRight: 60, safeInsetTop: 30, safeInsetBottom: 20,
  cameraScaleMin: 0.05, cameraScaleMax: 4, cameraSmallGraphScaleMax: 1.5,
}));
vi.mock("../../../tokens/topology-read-tokens", () => ({ readOntologyMapTokensOrNull: () => MAP_TOKENS }));
vi.mock("../../../flat-graph/tokens", () => ({ readFlatGraphTokens: () => ({ paint: { domainNamePx: 12 } }) }));
const forgetPlaces = vi.hoisted(() => vi.fn());
vi.mock("../../../flat-graph/scene", async (original) => ({ ...(await original<typeof import("../../../flat-graph/scene")>()), forgetFlatGraphPlaces: forgetPlaces, settleFlatGraph: () => {} }));
vi.mock("../../../dial/tokens", () => ({ readDialTokens: () => ({}) }));
vi.mock("../topology-world", async (original) => ({
  ...(await original<typeof import("../topology-world")>()),
  buildTopologyWorldSteps: function* (nodes: unknown, _edges: unknown, _tokens: unknown, _expand: unknown, dialInput: unknown, place: (model: unknown) => unknown, source: (request: unknown) => Promise<unknown>) {
    builds.dialInputs.push(dialInput);
    if (builds.dialModel !== null) place(builds.dialModel);
    yield;
    if (builds.laidOut.has(nodes)) yield source({});
    return builds.worlds.get(nodes);
  },
}));
// Every build spans more than one slice: it finishes only when the test hands the browser a turn,
// and a build waiting for a layout resumes on the turn after its reply.
vi.mock("./run-steps-sliced", () => ({
  runStepsSliced: (steps: Generator<unknown, unknown, unknown>, onDone: (world: unknown) => void, onError: (error: unknown) => void) => {
    let cancelled = false;
    const sliceOnTurn = (resume: () => IteratorResult<unknown, unknown>) => builds.pending.push(() => {
      if (cancelled) return;
      try {
        let step = resume();
        while (!step.done) {
          if (step.value instanceof Promise) {
            step.value.then((answer) => sliceOnTurn(() => steps.next(answer)), (error: unknown) => sliceOnTurn(() => steps.throw(error)));
            return;
          }
          step = steps.next();
        }
        onDone(step.value);
      } catch (error) {
        onError(error);
      }
    });
    sliceOnTurn(() => steps.next());
    return () => {
      cancelled = true;
    };
  },
}));

const ref = <T,>(current: T) => ({ current });
let concepts = 0;
/** The list of a graph no other list draws: one concept of its own. */
const ownConcept = () => [{ id: `own-${(concepts += 1)}`, label: "a" }] as never[];
function turn() {
  const ready = builds.pending.splice(0);
  act(() => {
    for (const run of ready) run();
  });
}
/** Lets every settled reply reach its build, then hands the browser the turn it resumes on. */
async function answerAndTurn() {
  await act(async () => {
    for (let k = 0; k < 4; k += 1) await Promise.resolve();
  });
  turn();
}
function worldOf() {
  const nodes = [{ id: "a", kind: "domain", x: 0, y: 0, homeX: 0, homeY: 0, parentId: null }];
  const bounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  return {
    nodes, nodeById: new Map(nodes.map((n) => [n.id, n])), edges: [], bounds, spineBounds: bounds,
    dial: { model: {}, scene: { graph: null } },
  } as unknown as TopologyWorld;
}
function worldSpanning(bounds: { minX: number; maxX: number; minY: number; maxY: number }) {
  const nodes = ["a", "b"].map((id, index) => {
    const x = index === 0 ? bounds.minX : bounds.maxX;
    const y = index === 0 ? bounds.minY : bounds.maxY;
    return { id, kind: "domain", x, y, homeX: x, homeY: y, parentId: null };
  });
  return { nodes, nodeById: new Map(nodes.map((n) => [n.id, n])), edges: [], bounds, spineBounds: bounds, dial: null } as unknown as TopologyWorld;
}
function storeOf() {
  return { placedBefore: vi.fn(() => false), markPlaced: vi.fn() } satisfies FlatPlacedStore;
}

function fixedRefs(worldRef: { current: TopologyWorld | null }) {
  return {
    worldRef, viewportRef: ref({ width: 0, height: 0, dpr: 1 }), cameraRef: ref(null), overviewFitRef: ref("full"),
    expandedParentsRef: ref(new Set()), clusteredIdsRef: ref(new Set()), cameraTokens: (t: unknown) => t, cameraTargetRef: ref(null),
    userDrivenCameraRef: ref(false), hasInitializedRef: ref(false), domeRuntimeRef: ref(null), overviewScaleRef: ref(1),
    cameraAngularFreqRef: ref(null), pendingSpotlightFitRef: ref(false), runSpotlightFitRef: ref(null), containerRef: ref(null),
    expand: { structure: "disc" }, previousNodeIdsRef: ref(new Set()), appearRef: ref(new Map()), bornNodeIdsRef: ref(new Set()),
    hasDependsEdgesRef: ref(false), hasContainsEdgesRef: ref(false), lastActiveMsRef: ref(0), simRef: ref(null),
    nodeDragRef: ref(null), pointerMachineRef: ref({ pressedNodeId: null }), realmDataRef: ref(null), view3dRef: ref(false), heatRef: ref(0), dragAffectedSetRef: ref(null), dragStartPosRef: ref(null), dragTugOffsetsRef: ref(new Map()),
    homeSpringsRef: ref(new Map()), homingActiveRef: ref(false), homeTargetOverrideRef: ref(null), previousPinnedNodeIdRef: ref(null),
    relayoutToken: 0, assembleOnOpen: true, arrivingDocuments: 0, fittedDataSourceKeyRef: ref(null), pendingFlatCameraRef: ref(null),
    dialLabels: null, loadProgress: null, placingTierRead: false,
    openBranchRootRef: ref(null), mapModelSource: () => Promise.reject("unused"),
    flatLayoutSource: () => Promise.resolve({ outcome: "settled" } as FlatLayoutReply), onArrangeFailureChange: () => {}, heldCamera: { target: () => null, neural: () => null, letGo: () => {}, left: () => null, forgetLeft: () => {} },
    canvasRef: ref(null), selectionCameraRef: ref(null), cameraGestureRevisionRef: ref(0), focusLeashPxRef: ref(null),
  };
}

describe("useTopologyWorldLifecycle with a build spanning several slices", () => {
  it("lays the first world out for the map's layout size while an ancestor still scales it", () => {
    const nodes = ownConcept();
    builds.worlds.set(nodes, worldOf());
    builds.dialInputs.length = 0;
    const container = document.createElement("div");
    container.style.width = "1216px";
    container.style.height = "800px";
    // A detached element has no computed size, as in a browser.
    document.body.append(container);
    // The map is painted at 0.995 of its size while the first build reads it.
    container.getBoundingClientRect = () => new DOMRect(3.04, 2, 1216 * 0.995, 800 * 0.995);
    const worldRef = ref<TopologyWorld | null>(null);
    const hook = renderHook(() => {
      useTopologyWorldLifecycle({ ...fixedRefs(worldRef), containerRef: ref(container), nodes, dataSourceKey: null, flatPlacedStore: storeOf(), edges: [] } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    });
    turn();
    const area = (builds.dialInputs[0] as { graphAreaPx: { width: number; height: number } | null } | undefined)?.graphAreaPx;
    expect(area).toEqual(overviewEntryArea(1216, 800, MAP_TOKENS, { padPx: { left: 12, right: 12, top: 12, bottom: 12 } }));
    hook.unmount();
    container.remove();
  });

  it("names the new folder's world, not the one still drawn, when concepts and key arrive together", () => {
    const sampleNodes = ownConcept();
    const folderNodes = ownConcept();
    const sample = worldOf();
    const folder = worldOf();
    builds.worlds.set(sampleNodes, sample);
    builds.worlds.set(folderNodes, folder);
    const worldRef = ref<TopologyWorld | null>(null);
    const fixed = fixedRefs(worldRef);
    const folderStore = storeOf();
    const hook = renderHook((live: { nodes: never[]; dataSourceKey: string | null; flatPlacedStore: FlatPlacedStore }) => {
      useTopologyWorldLifecycle({ ...fixed, ...live, edges: [] } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    }, { initialProps: { nodes: sampleNodes, dataSourceKey: null as string | null, flatPlacedStore: storeOf() } });
    turn();
    expect(worldRef.current).toBe(sample);

    hook.rerender({ nodes: folderNodes, dataSourceKey: "lifecycle-test-folder", flatPlacedStore: folderStore });
    expect(worldRef.current).toBe(sample);
    expect(folderStore.markPlaced, "the sample still drawn says nothing about the folder").not.toHaveBeenCalled();
    turn();

    expect(worldRef.current).toBe(folder);
    expect(isTierAssembling(folder)).toBe(true);
    expect(folderStore.markPlaced).toHaveBeenCalled();
    hook.unmount();
  });
});

describe("useTopologyWorldLifecycle opening a folder", () => {
  it.each([[false, "comes out of its project"], [true, "stands at home from the first frame"]])("placed before %s: a concept %s", (placedBefore) => {
    const nodes = ownConcept();
    const world = worldSpanning({ minX: 0, maxX: 100, minY: 0, maxY: 0 });
    const concept = world.nodes[1];
    concept.parentId = world.nodes[0].id;
    (world as unknown as { dial: unknown }).dial = { model: {}, scene: { graph: null } };
    builds.worlds.set(nodes, world);
    const store = storeOf();
    store.placedBefore.mockReturnValue(placedBefore);
    const hook = renderHook(() => {
      useTopologyWorldLifecycle({ ...fixedRefs(ref<TopologyWorld | null>(null)), nodes, dataSourceKey: `lifecycle-placed-${placedBefore}`, flatPlacedStore: store, edges: [] } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    });
    turn();
    stepTierAssembly(world, 0);
    expect(concept.x).toBe(placedBefore ? 100 : 0);
    hook.unmount();
  });
});

describe("rescuing a camera that shows no concept", () => {
  const resting = { tx: 0, ty: 0, tscale: 1 };
  const axis = (value: number) => ({ value, velocity: 0 });
  /** The map's target and owner after a rescue, with the camera at 0,0 and the Flat places at `bounds`. */
  function rescued(bounds: Parameters<typeof worldSpanning>[0], dome: { active: boolean } | null) {
    const world = worldSpanning(bounds);
    const fixed = {
      ...fixedRefs(ref<TopologyWorld | null>(world)), viewportRef: ref({ width: 1000, height: 800, dpr: 1 }), domeRuntimeRef: ref(dome),
      cameraRef: ref({ x: axis(0), y: axis(0), scale: axis(1) }), cameraTargetRef: ref(resting), userDrivenCameraRef: ref(true),
    };
    const hook = renderHook(() => useTopologyWorldLifecycle({ ...fixed, nodes: [], dataSourceKey: null, flatPlacedStore: storeOf(), edges: [] } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]));
    fixed.worldRef.current = world;
    hook.result.current.rescueCameraIfEverythingOffscreen(MAP_TOKENS as unknown as OntologyMapTokens);
    hook.unmount();
    return { target: fixed.cameraTargetRef.current, userDriven: fixed.userDrivenCameraRef.current, overview: computeOverviewCameraTarget(bounds, 1000, 800, MAP_TOKENS as unknown as OntologyMapTokens, world.nodes.length) };
  }
  const faraway = { minX: 5000, maxX: 5600, minY: 4000, maxY: 4400 };

  it("sends a Flat camera that shows nothing to the overview, and leaves one that shows a concept", () => {
    const { target, userDriven, overview } = rescued(faraway, null);
    expect(target).toEqual({ tx: overview.tx, ty: overview.ty, tscale: overview.tscale });
    expect(userDriven).toBe(false);
    expect(rescued({ minX: 100, maxX: 5600, minY: 100, maxY: 4400 }, null).target).toBe(resting);
  });

  it("leaves an active dome alone, which draws its concepts away from their Flat places", () => {
    expect(rescued(faraway, { active: true })).toMatchObject({ target: resting, userDriven: true });
  });
});

describe("useTopologyWorldLifecycle when the open folder's world is rebuilt larger", () => {
  type CameraTarget = ReturnType<typeof computeOverviewCameraTarget>;
  const VIEWPORT = { width: 1000, height: 800, dpr: 1 };
  const overviewOf = (world: TopologyWorld) => computeOverviewCameraTarget(world.bounds, VIEWPORT.width, VIEWPORT.height, MAP_TOKENS as unknown as OntologyMapTokens, world.nodes.length);

  function growFolder(between: (cameraTargetRef: { current: CameraTarget | null }) => void) {
    const firstNodes = ownConcept();
    const grownNodes = ownConcept();
    const first = worldSpanning({ minX: -100, maxX: 100, minY: -80, maxY: 80 });
    const grown = worldSpanning({ minX: -1200, maxX: 800, minY: -900, maxY: 700 });
    builds.worlds.set(firstNodes, first);
    builds.worlds.set(grownNodes, grown);
    const worldRef = ref<TopologyWorld | null>(null);
    const fixed = { ...fixedRefs(worldRef), viewportRef: ref(VIEWPORT), cameraTargetRef: ref<CameraTarget | null>(null) };
    const hook = renderHook((live: { nodes: never[] }) => {
      useTopologyWorldLifecycle({ ...fixed, ...live, dataSourceKey: "lifecycle-growth-folder", flatPlacedStore: storeOf(), edges: [] } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    }, { initialProps: { nodes: firstNodes } });
    turn();
    const firstOverview = { ...fixed.cameraTargetRef.current! };
    between(fixed.cameraTargetRef);
    hook.rerender({ nodes: grownNodes });
    turn();
    hook.unmount();
    return { fixed, first, grown, firstOverview };
  }

  it("aims the grown world's overview while the camera still rests on the first one", () => {
    const { fixed, first, grown, firstOverview } = growFolder(() => {});
    expect(firstOverview).toEqual(overviewOf(first));
    expect(overviewOf(grown), "the grown world needs another overview").not.toEqual(overviewOf(first));
    expect(fixed.cameraTargetRef.current).toEqual(overviewOf(grown));
  });

  it("keeps the camera while a concept that comes or goes leaves the whole map in view, and follows once one would not or little of the map is left", () => {
    const wide = (minX: number) => ({ minX, maxX: 100, minY: -80, maxY: 80 });
    const spans = [wide(-100), { ...wide(-100), maxX: 104 }, { ...wide(-100), minY: -60 }, wide(-1900), wide(-1100), wide(-700)];
    const lists = spans.map(() => ownConcept());
    const worlds = spans.map((bounds) => worldSpanning(bounds));
    lists.forEach((list, k) => builds.worlds.set(list, worlds[k]));
    const fixed = { ...fixedRefs(ref<TopologyWorld | null>(null)), viewportRef: ref(VIEWPORT), cameraTargetRef: ref<CameraTarget | null>(null) };
    const hook = renderHook((live: { nodes: never[] }) => {
      useTopologyWorldLifecycle({ ...fixed, ...live, dataSourceKey: "lifecycle-one-comes", flatPlacedStore: storeOf(), edges: [] } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    }, { initialProps: { nodes: lists[0]! } });
    turn();
    const cameraAfter = (k: number) => {
      hook.rerender({ nodes: lists[k]! });
      turn();
      return fixed.cameraTargetRef.current;
    };
    const rest = overviewOf(worlds[0]!);
    expect(overviewOf(worlds[1]!), "a fit would move it").not.toEqual(rest);
    expect(cameraAfter(1)).toEqual(rest);
    expect(cameraAfter(2)).toEqual(rest);
    expect(cameraAfter(3), "a map that left the window is framed again").toEqual(overviewOf(worlds[3]!));
    expect(cameraAfter(4), "three fifths of it are left").toEqual(overviewOf(worlds[3]!));
    expect(cameraAfter(5), "two fifths of it are left").toEqual(overviewOf(worlds[5]!));
    hook.unmount();
  });

  it("leaves a camera that was framed elsewhere where it is", () => {
    const framed = { tx: 40, ty: -20, tscale: 1.2 };
    const { fixed } = growFolder((cameraTargetRef) => {
      cameraTargetRef.current = framed;
    });
    expect(fixed.cameraTargetRef.current).toEqual(framed);
  });
});

describe("useTopologyWorldLifecycle when the person presses Arrange again", () => {
  function pressed({ inRealm }: { inRealm: boolean }) {
    const nodes = ownConcept();
    const drawn = worldOf();
    (drawn as unknown as { dial: unknown }).dial = { model: {}, scene: { graph: {} } };
    builds.worlds.set(nodes, drawn);
    builds.dialInputs.length = 0;
    forgetPlaces.mockClear();
    const worldRef = ref<TopologyWorld | null>(null);
    const fixed = { ...fixedRefs(worldRef), realmDataRef: ref(null as object | null), edges: [], flatPlacedStore: storeOf(), nodes, dataSourceKey: "lifecycle-arrange-again" };
    const hook = renderHook((live: { relayoutToken: number }) => {
      useTopologyWorldLifecycle({ ...fixed, ...live } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    }, { initialProps: { relayoutToken: 3 } });
    worldRef.current = drawn;
    if (inRealm) fixed.realmDataRef.current = {};
    const before = builds.dialInputs.length;
    hook.rerender({ relayoutToken: 3 });
    const untouched = forgetPlaces.mock.calls.length;
    hook.rerender({ relayoutToken: 4 });
    turn();
    hook.unmount();
    return { untouched, forgotten: forgetPlaces.mock.calls.length, laidOutAgain: builds.dialInputs.length - before };
  }

  it("lets the session's places go and lays the folder out again, once for the press", () => {
    expect(pressed({ inRealm: false })).toEqual({ untouched: 0, forgotten: 1, laidOutAgain: 1 });
  });

  it("keeps the folder's places while only one part of the map is open", () => {
    expect(pressed({ inRealm: true })).toMatchObject({ forgotten: 0 });
  });
});

describe("useTopologyWorldLifecycle when a save arrives while the map is laid out", () => {
  it("has the saved graph wait for the running layout until that map is drawn, and a folder still being read wait for none", () => {
    type Turn = { runningLayout?: RunningLayout };
    const graphs = [0, 1, 2, 3].map((k) => {
      const nodes = ownConcept();
      builds.worlds.set(nodes, worldOf());
      // The first two graphs are overtaken before their layout answers.
      if (k < 2) builds.laidOut.add(nodes);
      return nodes;
    });
    builds.dialInputs.length = 0;
    const worldRef = ref<TopologyWorld | null>(null);
    const fixed = fixedRefs(worldRef);
    const edges: never[] = [];
    const flatPlacedStore = storeOf();
    const hook = renderHook((live: { nodes: never[]; arrivingDocuments: number }) => {
      useTopologyWorldLifecycle({ ...fixed, ...live, dataSourceKey: "lifecycle-overtaken-folder", flatPlacedStore, edges, flatLayoutSource: () => new Promise(() => {}) } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    }, { initialProps: { nodes: graphs[0]!, arrivingDocuments: 0 } });
    const turnOf = (build: number) => (builds.dialInputs[build] as Turn).runningLayout;
    turn();
    turnOf(0)!.asked({} as FlatLayoutRequest, new Promise(() => {}), () => {});

    hook.rerender({ nodes: graphs[1]!, arrivingDocuments: 0 });
    turn();
    expect(turnOf(1)!.ended()).not.toBeNull();
    hook.rerender({ nodes: graphs[2]!, arrivingDocuments: 0 });
    turn();
    expect(turnOf(2)!.ended(), "the drawn map pins the next layout itself").toBeNull();

    hook.rerender({ nodes: graphs[3]!, arrivingDocuments: 40 });
    turn();
    expect(turnOf(3)).toBeUndefined();
    hook.unmount();
  });

  it("sets out again a domain that a save overtaken by the next one crowded, once the newest map stands", async () => {
    type Turn = { runningLayout: RunningLayout; settling: ReadonlySet<string> };
    const graphs = [0, 1].map((k) => {
      const nodes = ownConcept();
      builds.worlds.set(nodes, worldOf());
      if (k === 0) builds.laidOut.add(nodes);
      return nodes;
    });
    builds.dialInputs.length = 0;
    const worldRef = ref<TopologyWorld | null>(null);
    const fixed = { ...fixedRefs(worldRef), agentMarksFolder: null, lastInputMsRef: ref(-1e6), pointerMachineRef: ref({ phase: "idle", pressedNodeId: null }) };
    const edges: never[] = [];
    const flatPlacedStore = storeOf();
    const hook = renderHook((live: { nodes: never[] }) => {
      useTopologyWorldLifecycle({ ...fixed, ...live, dataSourceKey: "lifecycle-crowded-folder", flatPlacedStore, edges, flatLayoutSource: () => new Promise(() => {}) } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    }, { initialProps: { nodes: graphs[0]! } });
    const turnOf = (build: number) => builds.dialInputs[build] as Turn;
    turn();
    // The world holds "a" and no "gone": what a later save removed is not set out again.
    turnOf(0).runningLayout.asked({} as FlatLayoutRequest, Promise.resolve({ outcome: "settled", crowded: ["a", "gone"] } as unknown as FlatLayoutReply), () => {});

    await turnOf(0).runningLayout.ended();
    hook.rerender({ nodes: graphs[1]! });
    turn();
    expect(worldRef.current).toBe(builds.worlds.get(graphs[1]));
    turn();
    expect([...(turnOf(2)?.settling ?? [])]).toEqual(["a"]);
    hook.unmount();
  });
});

describe("useTopologyWorldLifecycle when the Flat layout gives no settled picture", () => {
  const reply = (outcome: FlatLayoutReply["outcome"]) => ({ outcome } as FlatLayoutReply);

  /** A map whose layouts the test answers one by one, as `answer` says. */
  function mapAnswering(answer: () => Promise<FlatLayoutReply>) {
    const worldRef = ref<TopologyWorld | null>(null);
    const fixed = fixedRefs(worldRef);
    const asked: Promise<FlatLayoutReply>[] = [];
    // One array for every render: a new one is a new graph, which rebuilds the world.
    const edges: never[] = [];
    const source: FlatLayoutSource = () => {
      const answered = answer();
      asked.push(answered);
      return answered;
    };
    const hook = renderHook((live: { nodes: never[] }) => {
      const [failure, setFailure] = useState<ArrangeFailure | null>(null);
      useTopologyWorldLifecycle({ ...fixed, ...live, dataSourceKey: "lifecycle-layout-folder", flatPlacedStore: storeOf(), edges, flatLayoutSource: source, onArrangeFailureChange: setFailure } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
      return failure;
    }, { initialProps: { nodes: [] as never[] } });
    return { worldRef, hook, asked };
  }
  function laidOutWorld() {
    const nodes = ownConcept();
    const world = worldOf();
    builds.worlds.set(nodes, world);
    builds.laidOut.add(nodes);
    return { nodes, world };
  }

  it("keeps the last drawn world when a layout is refused, ends the build, and draws the next picture once Arrange again settles", async () => {
    let refuse = false;
    const first = laidOutWorld();
    const next = laidOutWorld();
    const { worldRef, hook } = mapAnswering(() => (refuse ? Promise.reject("layout-failed") : Promise.resolve(reply("settled"))));
    hook.rerender({ nodes: first.nodes });
    turn();
    await answerAndTurn();
    expect(worldRef.current).toBe(first.world);
    expect(hook.result.current).toBeNull();

    refuse = true;
    hook.rerender({ nodes: next.nodes });
    turn();
    await answerAndTurn();
    expect(worldRef.current).toBe(first.world);
    expect(isWorldBuilding(worldRef)).toBe(false);
    expect(hook.result.current?.code).toBe("layout-failed");

    refuse = false;
    act(() => hook.result.current!.arrangeAgain());
    expect(hook.result.current).toBeNull();
    turn();
    await answerAndTurn();
    expect(worldRef.current).toBe(next.world);
    expect(hook.result.current).toBeNull();
    hook.unmount();
  });

  it("draws a seeded picture only where nothing was drawn, and shows the failure over it", async () => {
    const first = laidOutWorld();
    const next = laidOutWorld();
    const { worldRef, hook } = mapAnswering(() => Promise.resolve(reply("seeded")));
    hook.rerender({ nodes: first.nodes });
    turn();
    await answerAndTurn();
    expect(worldRef.current).toBe(first.world);
    expect(hook.result.current?.code).toBe("layout-failed");

    hook.rerender({ nodes: next.nodes });
    turn();
    await answerAndTurn();
    expect(worldRef.current).toBe(first.world);
    expect(isWorldBuilding(worldRef)).toBe(false);
    hook.unmount();
  });

  it("says nothing of a layout its own newer build cancelled, and draws only the newer one", async () => {
    const older = laidOutWorld();
    const newer = laidOutWorld();
    const answers: PromiseWithResolvers<FlatLayoutReply>[] = [];
    const { worldRef, hook } = mapAnswering(() => {
      const answer = Promise.withResolvers<FlatLayoutReply>();
      answers.push(answer);
      return answer.promise;
    });
    hook.rerender({ nodes: older.nodes });
    turn();
    hook.rerender({ nodes: newer.nodes });
    turn();
    expect(answers).toHaveLength(2);
    answers[1]!.resolve(reply("settled"));
    answers[0]!.reject(codedFailure("outdated"));
    await answerAndTurn();
    expect(worldRef.current).toBe(newer.world);
    expect(hook.result.current).toBeNull();
    expect(isWorldBuilding(worldRef)).toBe(false);
    hook.unmount();
  });

  it("says nothing of a layout another request of the page outdated, and ends the build", async () => {
    const only = laidOutWorld();
    const { worldRef, hook } = mapAnswering(() => Promise.reject(codedFailure("outdated")));
    hook.rerender({ nodes: only.nodes });
    turn();
    await answerAndTurn();
    expect(worldRef.current).toBeNull();
    expect(hook.result.current).toBeNull();
    expect(isWorldBuilding(worldRef)).toBe(false);
    hook.unmount();
  });

  it("names the deadline a layout still newest was cancelled by", async () => {
    const only = laidOutWorld();
    const { worldRef, hook } = mapAnswering(() => Promise.reject("cancelled"));
    hook.rerender({ nodes: only.nodes });
    turn();
    await answerAndTurn();
    expect(worldRef.current).toBeNull();
    expect(hook.result.current?.code).toBe("cancelled");
    hook.unmount();
  });
});

describe("useTopologyWorldLifecycle while a large folder is still read", () => {
  const TOTAL = 50_000;
  const BATCHES = 9;
  const LABELS = { reading: (read: number, total: number) => `${read} of ${total}`, settling: () => "settling" } as unknown as DialLabels;
  const DIAL_MODEL = { projects: [], domains: [], dependents: new Map() };
  // One array for every render: a new one is a new graph, which rebuilds the world.
  const EDGES: never[] = [];
  type Live = { nodes: never[]; loadProgress: { read: number; total: number } | null; arrivingDocuments: number; placingTierRead: boolean };

  function graphOf() {
    const nodes = ownConcept();
    const world = worldOf();
    (world.dial as unknown as { model: unknown }).model = DIAL_MODEL;
    builds.worlds.set(nodes, world);
    return { nodes, world };
  }

  /** Draws the folder's first part of `nodes`, its build placing the dial as a read with or without the capability tier. */
  function openWhileReading(nodes: never[], placingTierRead: boolean) {
    builds.dialInputs.length = 0;
    builds.dialModel = DIAL_MODEL;
    const worldRef = ref<TopologyWorld | null>(null);
    const fixed = fixedRefs(worldRef);
    const store = storeOf();
    const hook = renderHook((live: Live) => {
      useTopologyWorldLifecycle({ ...fixed, ...live, edges: EDGES, dataSourceKey: "lifecycle-reading-folder", flatPlacedStore: store, dialLabels: LABELS } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    }, { initialProps: { nodes, loadProgress: { read: 0, total: TOTAL }, arrivingDocuments: TOTAL, placingTierRead } as Live });
    turn();
    expect(worldRef.current?.dial).toBeTruthy();
    return { hook, fixed, worldRef, store };
  }

  /** Reports `BATCHES` read counts over the same graph; returns how many woke the map. */
  function readBatches(opened: ReturnType<typeof openWhileReading>, nodes: never[], placingTierRead: boolean) {
    let wakes = 0;
    for (let batch = 1; batch <= BATCHES; batch += 1) {
      opened.fixed.lastActiveMsRef.current = -1;
      opened.hook.rerender({ nodes, loadProgress: { read: (batch * TOTAL) / (BATCHES + 1), total: TOTAL }, arrivingDocuments: TOTAL, placingTierRead });
      turn();
      if (opened.fixed.lastActiveMsRef.current !== -1) wakes += 1;
    }
    return wakes;
  }

  afterEach(() => {
    builds.dialModel = null;
  });

  it("draws no frame for a read count the provisional map does not show", () => {
    const { nodes } = graphOf();
    const opened = openWhileReading(nodes, true);
    expect(readBatches(opened, nodes, true)).toBe(0);
    opened.hook.unmount();
  });

  it("redraws the reading line for every count it shows", () => {
    const { nodes } = graphOf();
    const opened = openWhileReading(nodes, false);
    expect(readBatches(opened, nodes, false)).toBe(BATCHES);
    opened.hook.unmount();
  });

  it("builds one world for a read whose graph the first part already held, and settles it in place", () => {
    const first = graphOf();
    const opened = openWhileReading(first.nodes, true);
    readBatches(opened, first.nodes, true);
    opened.hook.rerender({ nodes: first.nodes, loadProgress: null, arrivingDocuments: 0, placingTierRead: false });
    turn();
    expect(builds.dialInputs).toHaveLength(1);
    expect(opened.worldRef.current).toBe(first.world);
    expect(dialPlacementOf(first.world.dial!).state).toBe("settled");
    expect(opened.store.markPlaced).toHaveBeenCalledOnce();
    opened.hook.unmount();
  });

  it("builds the settled world again when the read ends on a grown graph", () => {
    const first = graphOf();
    const grown = graphOf();
    const opened = openWhileReading(first.nodes, true);
    readBatches(opened, first.nodes, true);
    opened.hook.rerender({ nodes: grown.nodes, loadProgress: null, arrivingDocuments: 0, placingTierRead: false });
    turn();
    expect(builds.dialInputs).toHaveLength(2);
    expect(opened.worldRef.current).toBe(grown.world);
    expect(dialPlacementOf(grown.world.dial!).state).toBe("settled");
    opened.hook.unmount();
  });
});

describe("useTopologyWorldLifecycle when the open folder is saved", () => {
  type MapNode = { id: string; kind: string; label: string; stale?: boolean; recentlyUpdated?: boolean; descendantCount?: number };
  type Live = { nodes: MapNode[]; dataSourceKey?: string };
  const FOLDER = "lifecycle-saved-folder";
  const EDGES: never[] = [];
  const concept = (id: string, label = id, more: Partial<MapNode> = {}): MapNode => ({ id, kind: "capability", label, ...more });

  const domain = (id: string, label = id): MapNode => concept(id, label, { kind: "domain" });

  /** A list of concepts and the world a whole build makes of it, `id` standing at `x` = its place * 100. */
  function graphOf(nodes: MapNode[], dial: unknown = null) {
    const placed = nodes.map((node, at) => ({ ...node, stale: node.stale ?? false, x: at * 100, y: 0, homeX: at * 100, homeY: 0, parentId: null }));
    const bounds = { minX: 0, maxX: 100, minY: 0, maxY: 0 };
    const world = {
      nodes: placed, nodeById: new Map(placed.map((node) => [node.id, node])), edges: [], edgeIndexByNode: new Map(), bounds, spineBounds: bounds, dial,
    } as unknown as TopologyWorld;
    builds.worlds.set(nodes, world);
    return { nodes, world };
  }

  function openFolder(nodes: MapNode[], flatLayoutSource?: () => Promise<FlatLayoutReply>) {
    builds.dialInputs.length = 0;
    const worldRef = ref<TopologyWorld | null>(null);
    const fixed = fixedRefs(worldRef);
    const store = storeOf();
    const hook = renderHook((live: Live) => {
      useTopologyWorldLifecycle({ ...fixed, ...(flatLayoutSource && { flatLayoutSource }), dataSourceKey: FOLDER, ...live, edges: EDGES, flatPlacedStore: store } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    }, { initialProps: { nodes } as Live });
    turn();
    const pointer = fixed.pointerMachineRef as unknown as { current: { pressedNodeId: string | null } };
    const hand = fixed.nodeDragRef as unknown as { current: { nodeId: string } | null };
    return { hook, fixed, worldRef, pointer, hand, builds: () => builds.dialInputs.length };
  }
  /** The pointer letting go, which a waiting map lands on once the map's own handling has let go. */
  const release = () => act(() => { window.dispatchEvent(new Event("pointerup")); });
  /** Runs two frames, as a build that resolves on its own needs. */
  const frame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const labelsOf = (world: TopologyWorld | null) => world!.nodes.map((node) => node.label);

  it("writes a new name and flag into the drawn world, builds nothing and draws a frame", () => {
    const first = graphOf([concept("a"), concept("b")]);
    const { hook, fixed, worldRef, hand, ...map } = openFolder(first.nodes);
    const held = { nodeId: "a" };
    hand.current = held;
    fixed.lastActiveMsRef.current = -1;
    hook.rerender({ nodes: [concept("a", "Pay"), concept("b", "b", { stale: true })] });
    turn();
    expect(map.builds()).toBe(1);
    expect(worldRef.current).toBe(first.world);
    expect(labelsOf(worldRef.current)).toEqual(["Pay", "b"]);
    expect(worldRef.current!.nodes[1]!.stale).toBe(true);
    expect(hand.current).toBe(held);
    expect(fixed.lastActiveMsRef.current).not.toBe(-1);
    hook.unmount();
  });

  it("goes on with one build while a save's lists differ only in marks, and draws the newest marks", () => {
    const first = graphOf([concept("a")]);
    const grown = graphOf([concept("a"), concept("b")]);
    const { hook, worldRef, ...map } = openFolder(first.nodes);
    hook.rerender({ nodes: grown.nodes });
    hook.rerender({ nodes: [concept("a"), concept("b", "b", { recentlyUpdated: true })] });
    const newest = [concept("a", "a", { descendantCount: 3 }), concept("b", "b", { recentlyUpdated: true })];
    hook.rerender({ nodes: newest });
    expect(isWorldBuilding(worldRef)).toBe(true);
    turn();
    expect(map.builds(), "the opened folder's build and the save's").toBe(2);
    expect(worldRef.current).toBe(grown.world);
    expect(worldRef.current!.nodes.map(({ fresh, count }) => [fresh, count])).toEqual([[undefined, 3], [true, undefined]]);

    hook.rerender({ nodes: newest.map((node) => ({ ...node, stale: true })) });
    turn();
    expect(map.builds(), "marks after the swap are written into the drawn world").toBe(2);
    expect(worldRef.current!.nodes.every((node) => node.stale)).toBe(true);
    hook.unmount();
  });

  it("builds the newest marks when the world it went on with cannot take them", () => {
    const first = graphOf([concept("a")]);
    const grown = graphOf([concept("a"), concept("b")]);
    (grown.world.nodes as unknown[]).pop();
    const dated = graphOf([concept("a", "a", { recentlyUpdated: true }), concept("b")]);
    const { hook, worldRef, ...map } = openFolder(first.nodes);
    hook.rerender({ nodes: grown.nodes });
    hook.rerender({ nodes: dated.nodes });
    turn();
    turn();
    expect(worldRef.current).toBe(dated.world);
    expect(map.builds()).toBe(3);
    hook.unmount();
  });

  it("starts the build again when the folder moved past the lists it went on from", async () => {
    const first = graphOf([concept("a")]);
    const grown = graphOf([concept("a"), concept("b")]);
    const dated = graphOf([concept("a"), concept("b", "b", { recentlyUpdated: true })]);
    const answers: (() => Promise<FlatLayoutReply>)[] = [() => Promise.reject(codedFailure("outdated"))];
    builds.laidOut.add(grown.nodes);
    const { hook, worldRef, ...map } = openFolder(first.nodes, () => answers.shift()!());
    hook.rerender({ nodes: grown.nodes });
    turn();
    hook.rerender({ nodes: dated.nodes });
    await answerAndTurn();
    turn();
    expect(worldRef.current).toBe(dated.world);
    expect(map.builds()).toBe(3);
    hook.unmount();
  });

  it("builds whole for another folder, and for a name the drawn layout measured", () => {
    const first = graphOf([domain("a"), concept("b")], { model: { domainById: new Map(), capabilityById: new Map() }, scene: { graph: null } });
    const renamed = graphOf([domain("a", "Pay"), concept("b")]);
    const elsewhere = graphOf([domain("a", "Pay"), concept("b")]);
    const { hook, worldRef, ...map } = openFolder(first.nodes);
    hook.rerender({ nodes: renamed.nodes });
    turn();
    expect(worldRef.current).toBe(renamed.world);
    hook.rerender({ nodes: elsewhere.nodes, dataSourceKey: "lifecycle-another-folder" });
    turn();
    expect(worldRef.current).toBe(elsewhere.world);
    expect(map.builds()).toBe(3);
    hook.unmount();
  });

  it("builds whole for a new name while a branch is open, whose own picture measured it", () => {
    const first = graphOf([concept("a")]);
    const renamed = graphOf([concept("a", "Pay")]);
    const { hook, fixed, worldRef } = openFolder(first.nodes);
    (fixed.realmDataRef as { current: unknown }).current = {};
    hook.rerender({ nodes: renamed.nodes });
    turn();
    expect(worldRef.current).toBe(renamed.world);
    hook.unmount();
  });

  it("keeps the node in the hand until release, names it at once, and swaps only the newest map in", async () => {
    const first = graphOf([concept("a"), concept("b")]);
    const second = graphOf([concept("a", "Pay"), concept("b"), concept("c")]);
    const third = graphOf([concept("a", "Pay now"), concept("b"), concept("c"), concept("d")]);
    const { hook, fixed, worldRef, hand } = openFolder(first.nodes);
    const held = { nodeId: "a" };
    hand.current = held;
    Object.assign(worldRef.current!.nodes[0]!, { x: 40, y: 30 });

    hook.rerender({ nodes: second.nodes });
    turn();
    await frame();
    expect(worldRef.current).toBe(first.world);
    expect(hand.current).toBe(held);
    expect(isWorldBuilding(worldRef)).toBe(true);
    expect(labelsOf(worldRef.current)).toEqual(["Pay", "b"]);

    hook.rerender({ nodes: third.nodes });
    turn();
    await frame();
    expect(worldRef.current).toBe(first.world);
    expect(labelsOf(worldRef.current)).toEqual(["Pay now", "b"]);

    hand.current = null;
    // Nothing swaps on a frame alone: the release itself lands the map.
    await frame();
    expect(worldRef.current).toBe(first.world);
    await release();
    expect(worldRef.current).toBe(third.world);
    expect(isWorldBuilding(worldRef)).toBe(false);
    expect([...(fixed.homeSpringsRef.current as Map<string, unknown>).keys()]).toEqual(["a"]);
    expect(worldRef.current!.nodes[0]).toMatchObject({ x: 40, y: 30, homeX: 0, homeY: 0 });
    hook.unmount();
  });

  it("lets the concepts a save moved travel from where they were last drawn, and stirs no other", () => {
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => concept(id));
    const { hook, fixed, worldRef } = openFolder(graphOf([a!, b!]).nodes);
    const springs = () => fixed.homeSpringsRef.current as Map<string, { x: { value: number; velocity: number } }>;
    const places = () => Object.fromEntries(worldRef.current!.nodes.map((node) => [node.id, [node.x, node.homeX]]));

    hook.rerender({ nodes: graphOf([a!, c!, b!]).nodes });
    turn();
    expect([...springs().keys()], "only the moved one").toEqual(["b"]);
    expect(places(), "a stays, the new c stands at its own place").toEqual({ a: [0, 0], b: [100, 200], c: [100, 100] });
    expect(fixed.homingActiveRef.current).toBe(true);

    // Half way there, at speed, the next save asks for a place further on.
    springs().set("b", { x: { value: 150, velocity: 300 }, y: { value: 0, velocity: 0 } } as never);
    worldRef.current!.nodeById.get("b")!.x = 150;
    hook.rerender({ nodes: graphOf([a!, c!, d!, b!]).nodes });
    turn();
    expect(places()).toEqual({ a: [0, 0], b: [150, 300], c: [100, 100], d: [200, 200] });
    expect(springs().get("b")!.x).toEqual({ value: 150, velocity: 300 });
    hook.unmount();
  });

  it("keeps the drawn world while a project taken out of it fades, then swaps; one concept that leaves goes at once", async () => {
    const project = (id: string) => concept(id, id, { kind: "project" });
    const [shop, ops, a, b] = [project("shop"), project("ops"), domain("a"), domain("b")];
    const opened = graphOf([shop, a, concept("c"), ops, b]);
    const { hook, worldRef } = openFolder(opened.nodes);

    const smaller = graphOf([shop, a, ops, b]);
    hook.rerender({ nodes: smaller.nodes });
    turn();
    expect(worldRef.current, "no project left").toBe(smaller.world);

    const alone = graphOf([shop, a]);
    hook.rerender({ nodes: alone.nodes });
    turn();
    expect(worldRef.current, "ops is still fading").toBe(smaller.world);
    expect(["shop", "a", "ops", "b"].filter((id) => isLeaving(smaller.world, id))).toEqual(["ops", "b"]);
    expect(isWorldBuilding(worldRef)).toBe(true);
    // A save that brings the project back while it fades leaves nothing fading.
    const back = graphOf([shop, a, ops, b, concept("d")]);
    hook.rerender({ nodes: back.nodes });
    expect(isLeaving(smaller.world, "ops")).toBe(false);
    turn();
    expect(worldRef.current).toBe(back.world);

    const gone = graphOf([shop, a, concept("e")]);
    hook.rerender({ nodes: gone.nodes });
    turn();
    expect(worldRef.current).toBe(back.world);
    await vi.waitFor(() => expect(worldRef.current).toBe(gone.world));
    hook.unmount();
  });

  it("waits while a node is pressed, before the press becomes a drag", async () => {
    const first = graphOf([concept("a")]);
    const grown = graphOf([concept("a"), concept("b")]);
    const { hook, worldRef, pointer } = openFolder(first.nodes);
    pointer.current = { pressedNodeId: "a" };
    hook.rerender({ nodes: grown.nodes });
    turn();
    await frame();
    expect(worldRef.current).toBe(first.world);
    pointer.current = { pressedNodeId: null };
    await release();
    expect(worldRef.current).toBe(grown.world);
    hook.unmount();
  });

  it("drops a waiting map the folder moved past: the saved graph is drawn again", async () => {
    const first = graphOf([concept("a"), concept("b")]);
    const grown = graphOf([concept("a"), concept("b"), concept("c")]);
    const { hook, worldRef, hand } = openFolder(first.nodes);
    hand.current = { nodeId: "a" };
    hook.rerender({ nodes: grown.nodes });
    turn();
    hook.rerender({ nodes: first.nodes.map((node) => ({ ...node })) });
    turn();
    hand.current = null;
    await frame();
    expect(worldRef.current).toBe(first.world);
    expect(isWorldBuilding(worldRef)).toBe(false);
    hook.unmount();
  });
});
