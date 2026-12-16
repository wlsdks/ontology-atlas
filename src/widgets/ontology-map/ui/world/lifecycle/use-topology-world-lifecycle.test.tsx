import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { DialLabels, DialMemory } from "../../../dial/dial-shapes";
import { dialPlacementOf } from "../../../dial/placement";
import { isTierAssembling } from "../../../morph/tier-assembly";
import type { FlatRingMemoryStore } from "../../loop/topology-loop-contract";
import type { TopologyWorld } from "../topology-world";
import type { OntologyMapTokens } from "../../../tokens/read-map-tokens";
import { computeOverviewCameraTarget, overviewEntryArea } from "../../camera/target/fit-targets";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import type { FlatLayoutSource } from "@/shared/lib/open-vault/flat-layout-client";
import type { FlatLayoutReply } from "@/shared/lib/open-vault/flat-layout-wire";
import { useTopologyWorldLifecycle, type ArrangeFailure } from "./use-topology-world-lifecycle";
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
function worldOf(memory: DialMemory) {
  const nodes = [{ id: "a", kind: "domain", x: 0, y: 0, homeX: 0, homeY: 0, parentId: null }];
  const bounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  return {
    nodes, nodeById: new Map(nodes.map((n) => [n.id, n])), edges: [], bounds, spineBounds: bounds,
    dial: { model: {}, scene: { memory, graph: null } },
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
function storeOf(): FlatRingMemoryStore & { written: DialMemory[] } {
  const written: DialMemory[] = [];
  return { written, current: () => null, write: (memory) => void written.push(memory) };
}

function fixedRefs(worldRef: { current: TopologyWorld | null }) {
  return {
    worldRef, viewportRef: ref({ width: 0, height: 0, dpr: 1 }), cameraRef: ref(null), overviewFitRef: ref("full"),
    expandedParentsRef: ref(new Set()), clusteredIdsRef: ref(new Set()), cameraTokens: (t: unknown) => t, cameraTargetRef: ref(null),
    userDrivenCameraRef: ref(false), hasInitializedRef: ref(false), domeRuntimeRef: ref(null), overviewScaleRef: ref(1),
    cameraAngularFreqRef: ref(null), pendingSpotlightFitRef: ref(false), runSpotlightFitRef: ref(null), containerRef: ref(null),
    expand: { structure: "disc" }, previousNodeIdsRef: ref(new Set()), appearRef: ref(new Map()), bornNodeIdsRef: ref(new Set()),
    hasDependsEdgesRef: ref(false), hasContainsEdgesRef: ref(false), lastActiveMsRef: ref(0), simRef: ref(null),
    nodeDragRef: ref(null), heatRef: ref(0), dragAffectedSetRef: ref(null), dragStartPosRef: ref(null), dragTugOffsetsRef: ref(new Map()),
    homeSpringsRef: ref(new Map()), homingActiveRef: ref(false), homeTargetOverrideRef: ref(null), previousPinnedNodeIdRef: ref(null),
    assembleOnOpen: true, arrivingDocuments: 0, fittedDataSourceKeyRef: ref(null), pendingFlatCameraRef: ref(null),
    dialLabels: null, loadProgress: null, placingTierRead: false,
    flatLayoutSource: () => Promise.resolve({ outcome: "settled" } as FlatLayoutReply), onArrangeFailureChange: () => {},
  };
}

beforeAll(() => {
  window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia;
});

describe("useTopologyWorldLifecycle with a build spanning several slices", () => {
  it("lays the first world out for the map's layout size while the entry fade still scales it", () => {
    const nodes: never[] = [];
    builds.worlds.set(nodes, worldOf({ ring: "first" } as unknown as DialMemory));
    builds.dialInputs.length = 0;
    const container = document.createElement("div");
    container.style.width = "1216px";
    container.style.height = "800px";
    // The entry fade paints the map at 0.995 of its size while the first build reads it.
    container.getBoundingClientRect = () => new DOMRect(3.04, 2, 1216 * 0.995, 800 * 0.995);
    const worldRef = ref<TopologyWorld | null>(null);
    const hook = renderHook(() => {
      useTopologyWorldLifecycle({ ...fixedRefs(worldRef), containerRef: ref(container), nodes, dataSourceKey: null, flatRingMemory: storeOf(), edges: [] } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    });
    turn();
    const area = (builds.dialInputs[0] as { graphAreaPx: { width: number; height: number } | null } | undefined)?.graphAreaPx;
    expect(area).toEqual(overviewEntryArea(1216, 800, MAP_TOKENS, { padPx: { left: 12, right: 12, top: 12, bottom: 12 } }));
    hook.unmount();
  });

  it("names the new folder's world, not the one still drawn, when concepts and key arrive together", () => {
    const sampleMemory = { ring: "sample" } as unknown as DialMemory;
    const folderMemory = { ring: "folder" } as unknown as DialMemory;
    const sampleNodes: never[] = [];
    const folderNodes: never[] = [];
    const sample = worldOf(sampleMemory);
    const folder = worldOf(folderMemory);
    builds.worlds.set(sampleNodes, sample);
    builds.worlds.set(folderNodes, folder);
    const worldRef = ref<TopologyWorld | null>(null);
    const fixed = fixedRefs(worldRef);
    const folderStore = storeOf();
    const hook = renderHook((live: { nodes: never[]; dataSourceKey: string | null; flatRingMemory: FlatRingMemoryStore }) => {
      useTopologyWorldLifecycle({ ...fixed, ...live, edges: [] } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
    }, { initialProps: { nodes: sampleNodes, dataSourceKey: null as string | null, flatRingMemory: storeOf() } });
    turn();
    expect(worldRef.current).toBe(sample);

    hook.rerender({ nodes: folderNodes, dataSourceKey: "lifecycle-test-folder", flatRingMemory: folderStore });
    expect(worldRef.current).toBe(sample);
    expect(folderStore.written).toEqual([]);
    turn();

    expect(worldRef.current).toBe(folder);
    expect(isTierAssembling(folder)).toBe(true);
    expect(folderStore.written).not.toContain(sampleMemory);
    hook.unmount();
  });
});

describe("useTopologyWorldLifecycle when the open folder's world is rebuilt larger", () => {
  type CameraTarget = ReturnType<typeof computeOverviewCameraTarget>;
  const VIEWPORT = { width: 1000, height: 800, dpr: 1 };
  const overviewOf = (world: TopologyWorld) => computeOverviewCameraTarget(world.bounds, VIEWPORT.width, VIEWPORT.height, MAP_TOKENS as unknown as OntologyMapTokens, world.nodes.length);

  function growFolder(between: (cameraTargetRef: { current: CameraTarget | null }) => void) {
    const firstNodes: never[] = [];
    const grownNodes: never[] = [];
    const first = worldSpanning({ minX: -100, maxX: 100, minY: -80, maxY: 80 });
    const grown = worldSpanning({ minX: -1200, maxX: 800, minY: -900, maxY: 700 });
    builds.worlds.set(firstNodes, first);
    builds.worlds.set(grownNodes, grown);
    const worldRef = ref<TopologyWorld | null>(null);
    const fixed = { ...fixedRefs(worldRef), viewportRef: ref(VIEWPORT), cameraTargetRef: ref<CameraTarget | null>(null) };
    const hook = renderHook((live: { nodes: never[] }) => {
      useTopologyWorldLifecycle({ ...fixed, ...live, dataSourceKey: "lifecycle-growth-folder", flatRingMemory: storeOf(), edges: [] } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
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

  it("leaves a camera that was framed elsewhere where it is", () => {
    const framed = { tx: 40, ty: -20, tscale: 1.2 };
    const { fixed } = growFolder((cameraTargetRef) => {
      cameraTargetRef.current = framed;
    });
    expect(fixed.cameraTargetRef.current).toEqual(framed);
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
      useTopologyWorldLifecycle({ ...fixed, ...live, dataSourceKey: "lifecycle-layout-folder", flatRingMemory: storeOf(), edges, flatLayoutSource: source, onArrangeFailureChange: setFailure } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
      return failure;
    }, { initialProps: { nodes: [] as never[] } });
    return { worldRef, hook, asked };
  }
  function laidOutWorld(memory: string) {
    const nodes: never[] = [];
    const world = worldOf({ ring: memory } as unknown as DialMemory);
    builds.worlds.set(nodes, world);
    builds.laidOut.add(nodes);
    return { nodes, world };
  }

  it("keeps the last drawn world when a layout is refused, ends the build, and draws the next picture once Arrange again settles", async () => {
    let refuse = false;
    const first = laidOutWorld("first");
    const next = laidOutWorld("next");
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
    const first = laidOutWorld("seeded-first");
    const next = laidOutWorld("seeded-next");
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
    const older = laidOutWorld("older");
    const newer = laidOutWorld("newer");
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
    const only = laidOutWorld("outdated-elsewhere");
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
    const only = laidOutWorld("deadline");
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
  const DIAL_MODEL = { domains: [], dependents: new Map() };
  // One array for every render: a new one is a new graph, which rebuilds the world.
  const EDGES: never[] = [];
  type Live = { nodes: never[]; loadProgress: { read: number; total: number } | null; arrivingDocuments: number; placingTierRead: boolean };

  function graphOf(memory: string) {
    const nodes: never[] = [];
    const world = worldOf({ ring: memory } as unknown as DialMemory);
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
      useTopologyWorldLifecycle({ ...fixed, ...live, edges: EDGES, dataSourceKey: "lifecycle-reading-folder", flatRingMemory: store, dialLabels: LABELS } as unknown as Parameters<typeof useTopologyWorldLifecycle>[0]);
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
    const { nodes } = graphOf("provisional");
    const opened = openWhileReading(nodes, true);
    expect(readBatches(opened, nodes, true)).toBe(0);
    opened.hook.unmount();
  });

  it("redraws the reading line for every count it shows", () => {
    const { nodes } = graphOf("reading");
    const opened = openWhileReading(nodes, false);
    expect(readBatches(opened, nodes, false)).toBe(BATCHES);
    opened.hook.unmount();
  });

  it("builds one world for a read whose graph the first part already held, and settles it in place", () => {
    const first = graphOf("whole-first");
    const opened = openWhileReading(first.nodes, true);
    readBatches(opened, first.nodes, true);
    opened.hook.rerender({ nodes: first.nodes, loadProgress: null, arrivingDocuments: 0, placingTierRead: false });
    turn();
    expect(builds.dialInputs).toHaveLength(1);
    expect(opened.worldRef.current).toBe(first.world);
    expect(dialPlacementOf(first.world.dial!).state).toBe("settled");
    expect(opened.store.written).toEqual([first.world.dial!.scene.memory]);
    opened.hook.unmount();
  });

  it("builds the settled world again when the read ends on a grown graph", () => {
    const first = graphOf("grown-first");
    const grown = graphOf("grown-last");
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
