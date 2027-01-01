import {
  useEffect,
  useRef,
  type RefObject
} from "react";
import { keepEqualSet } from "@/shared/lib/identity/keep-if-equal";
import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { DomeRuntime } from "../../../model/dome-view/runtime";
import type { TopologyMapLensKind } from "../../../model/visibility/path-lens";
import { EGO_NEIGHBOR_LIMIT, rankEgoNeighborsByDOI } from "../../../model/visibility/focus-state";
import { computeClusterFitTarget } from "../../camera/target/focus-fit";
import { readOntologyMapTokensOrNull } from "../../../tokens/topology-read-tokens";
import { type TopologyWorld } from "../topology-world";

interface Dependencies {
  previousExpandedParentsRef: RefObject<ReadonlySet<string>>;
  expandedParents: ReadonlySet<string>;
  expandedParentsRef: RefObject<ReadonlySet<string>>;
  lastActiveMsRef: RefObject<number>;
  worldRef: RefObject<TopologyWorld | null>;
  viewportRef: RefObject<{ width: number; height: number; dpr: number; }>;
  hasInitializedRef: RefObject<boolean>;
  overviewScaleRef: RefObject<number>;
  cameraTokens: <T extends { safeInsetLeft: number; safeInsetRight: number; }>(tokens: T) => T;
  dampingRef: RefObject<number>;
  cameraTargetRef: RefObject<CameraTarget>;
  userDrivenCameraRef: RefObject<boolean>;
  cameraAngularFreqRef: RefObject<number | null>;
  beginCameraTween: (target: CameraTarget, durationOverrideMs?: number) => void;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  mapLensKindRef: RefObject<TopologyMapLensKind>;
  /** What the recent-changes lens lights, null while it is off. */
  recentLensIds: ReadonlySet<string> | null;
}

/** Apply expansion changes to the visibility and appearance clocks. */
export function useTopologyClusterExpansion({
  previousExpandedParentsRef,
  expandedParents,
  expandedParentsRef,
  lastActiveMsRef,
  worldRef,
  viewportRef,
  hasInitializedRef,
  overviewScaleRef,
  cameraTokens,
  dampingRef,
  cameraTargetRef,
  userDrivenCameraRef,
  cameraAngularFreqRef,
  beginCameraTween,
  domeRuntimeRef,
  mapLensKindRef,
  recentLensIds,
}: Dependencies) {
  const previousRecentLensRef = useRef(recentLensIds);

  useEffect(() => {
    const previous = previousExpandedParentsRef.current;
    previousExpandedParentsRef.current = expandedParents;
    expandedParentsRef.current = expandedParents;
    const lensBefore = previousRecentLensRef.current;
    previousRecentLensRef.current = recentLensIds;
    const openedByLens = recentLensIds !== null && (lensBefore === null || keepEqualSet(lensBefore, recentLensIds) !== lensBefore);
    // An expansion toggle is a static state transition: wake even while idle
    // skipping so the collapsed children appearing or disappearing is drawn at
    // once.
    lastActiveMsRef.current = performance.now();

    // Dive the camera to the newly expanded parent; a collapse leaves the camera alone. Children reveal
    // through tier alpha as the camera descends, reusing the existing ramp.
    let newlyExpanded: string | null = null;
    for (const id of expandedParents) {
      if (!previous.has(id)) {
        newlyExpanded = id;
        break;
      }
    }
    if (newlyExpanded === null) return;
    // The lens opens what holds its concepts so they can be lit; it moves the map for nobody.
    if (openedByLens) return;
    /*
     * 3D draws every node and frames with its own projection, so a dive from 2D coordinates would aim at
     * nothing; a selection opening its ancestors must not move the 3D view.
     */
    if (domeRuntimeRef.current?.active) return;
    // A path opens its own ancestors and frames itself: a dive into the first of them would leave its other end off the map.
    if (mapLensKindRef.current === "path") return;
    const tokens = readOntologyMapTokensOrNull();
    const world = worldRef.current;
    const { width, height } = viewportRef.current;
    if (!tokens || !world || width <= 0 || height <= 0 || !hasInitializedRef.current) return;
    const overviewEntryScale = overviewScaleRef.current * tokens.overviewEntryRatio;
    // The dive fits the bbox of **this batch** (the top DOI-ranked children),
    // not the whole disc: few and large beats pulling far back to contain, say,
    // all 108 children when only the top 24 are actually drawn. The rest are
    // collapsed, so they need no framing. Only gated children are ranked, by
    // the same rule as the density gate's domain exemption. Below the threshold
    // there is no restriction at all.
    const gatedChildren = (world.childrenByParent.get(newlyExpanded) ?? []).filter(
      (c) => world.nodeById.get(c)?.kind !== "domain",
    );
    let batchRestrict: Set<string> | null = null;
    if (gatedChildren.length > EGO_NEIGHBOR_LIMIT) {
      const ranked = rankEgoNeighborsByDOI(
        gatedChildren.map((id) => ({
          id,
          kind: world.nodeById.get(id)?.kind ?? "element",
          degree: world.neighborMap.get(id)?.size ?? 0,
          // childrenByParent is derived from containment, so every entry is a
          // `contains` edge — a uniform weight, which keeps the relative order
          // deterministic.
          relationType: "contains",
        })),
      );
      batchRestrict = new Set<string>([newlyExpanded, ...ranked.slice(0, EGO_NEIGHBOR_LIMIT)]);
    }
    /*
     * Go through `cameraTokens` like every other camera move, so the fan is framed against the free area
     * rather than the whole window while a panel covers part of it.
     */
    const target = computeClusterFitTarget(world, cameraTokens(tokens), width, height, newlyExpanded, overviewEntryScale, batchRestrict);
    if (!target) return;
    dampingRef.current = tokens.cameraDampingDefault;
    cameraTargetRef.current = target;
    userDrivenCameraRef.current = false;
    // Programmatic camera move: a cubic ease-in-out tween, delegated to the
    // spring under reduced-motion. angfreq is the value the spring takes over
    // with once the tween ends or is interrupted.
    cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
    beginCameraTween(target);
  }, [expandedParents, beginCameraTween, cameraTokens, domeRuntimeRef, previousExpandedParentsRef, expandedParentsRef, recentLensIds, lastActiveMsRef, worldRef, viewportRef, hasInitializedRef, overviewScaleRef, dampingRef, cameraTargetRef, userDrivenCameraRef, cameraAngularFreqRef, mapLensKindRef]);

}
