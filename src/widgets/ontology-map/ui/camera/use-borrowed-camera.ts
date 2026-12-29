import { useEffect, useMemo, useRef, type RefObject } from "react";

import { axesAt, type CameraAxes, type CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { letBorrowsGo, settleBorrows, type BorrowedPlace, type CameraBorrow, type CameraBorrower } from "../../model/camera/borrowed-camera";
import type { CameraTweenEase } from "../../model/camera/camera-easing";
import type { DomeRuntime } from "../../model/dome-view/runtime";
import { sameCameraTarget, type SelectionCamera } from "../../model/camera/flat-selection-camera";
import type { RealmTransitionState } from "../../model/realm/realm-transition";
import type { TopologyMapLensKind } from "../../model/visibility/path-lens";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { readOntologyMapTokensOrNull } from "../../tokens/topology-read-tokens";
import { dialOverviewFit } from "../world/framing/dial-world-framing";
import type { TopologyWorld } from "../world/topology-world";
import { computeOverviewCameraTarget } from "./target/fit-targets";
import type { FocusLeashPx } from "./target/pan-leash";
import { overviewBoundsFor } from "./topology-overview-fit";

interface Dependencies {
  mapLensKind: TopologyMapLensKind;
  constellationFocusId: string | null;
  /** The workarounds lens is open, counted or not. */
  lensOpen: boolean;
  /** The list of visits is open. */
  visitsOpen: boolean;
  focusedSlug: string | null;
  /** Names the panel the page shows beside the map; a new value is a panel opening or closing. */
  inspecting: string;
  onSideInsetsChangeRef: RefObject<(() => void) | null>;
  dataSourceKey: string | null;
  relayoutToken: number;
  fitViewToken: number;
  /** Raised once a side of the map gained or lost a panel and its tokens name the new free map. */
  roomFitToken: number;
  indexExpanded: boolean;
  initialFitTokensRef: RefObject<{ relayout: number; fitView: number }>;
  runOverviewFit: () => void;
  runSpotlightFitRef: RefObject<(() => boolean) | null>;
  beginCameraTween: (target: CameraTarget, durationOverrideMs?: number, ease?: CameraTweenEase) => void;
  cameraTokens: (tokens: OntologyMapTokens) => OntologyMapTokens;
  cameraRef: RefObject<CameraAxes>;
  cameraTargetRef: RefObject<CameraTarget>;
  reducedMotionRef: RefObject<boolean>;
  userDrivenCameraRef: RefObject<boolean>;
  cameraGestureRevisionRef: RefObject<number>;
  dampingRef: RefObject<number>;
  cameraAngularFreqRef: RefObject<number | null>;
  lastActiveMsRef: RefObject<number>;
  focusLeashPxRef: RefObject<FocusLeashPx | null>;
  selectionCameraRef: RefObject<SelectionCamera | null>;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  realmTransitionRef: RefObject<RealmTransitionState>;
  worldRef: RefObject<TopologyWorld | null>;
  viewportRef: RefObject<{ width: number; height: number; dpr: number }>;
  overviewFitRef: RefObject<"full" | "spine">;
  expandedParentsRef: RefObject<ReadonlySet<string>>;
  clusteredIdsRef: RefObject<ReadonlySet<string>>;
}

/**
 * The camera a path, a set, the visits or the workarounds lens borrows for its own view, given back when it
 * closes, and the fits the page asks for. It stands above the effects that frame those views, so the
 * place is noted before any of them moves the camera.
 */
export function useBorrowedCamera({
  mapLensKind, constellationFocusId, lensOpen, visitsOpen, focusedSlug, inspecting, onSideInsetsChangeRef, dataSourceKey, relayoutToken, fitViewToken, roomFitToken, indexExpanded,
  initialFitTokensRef, runOverviewFit, runSpotlightFitRef, beginCameraTween, cameraTokens, cameraRef, cameraTargetRef, reducedMotionRef, userDrivenCameraRef,
  cameraGestureRevisionRef, dampingRef, cameraAngularFreqRef, lastActiveMsRef, focusLeashPxRef, selectionCameraRef, domeRuntimeRef,
  realmTransitionRef, worldRef, viewportRef, overviewFitRef, expandedParentsRef, clusteredIdsRef,
}: Dependencies) {
  const heldRef = useRef<CameraBorrow[]>([]);
  const mountedRef = useRef(false);
  /** The place given back last, with the list as it stood when that place was taken: the room fit its return raises must not undo it. */
  const returnedRef = useRef<{ camera: CameraTarget; indexExpanded: boolean } | null>(null);
  const takenWithIndexRef = useRef(indexExpanded);
  const open = useMemo(() => {
    const borrowers: CameraBorrower[] = [];
    if (lensOpen) borrowers.push("workarounds");
    if (visitsOpen) borrowers.push("visits");
    if (mapLensKind === "path") borrowers.push("path");
    else if (constellationFocusId !== null) borrowers.push("set");
    return borrowers;
  }, [constellationFocusId, lensOpen, mapLensKind, visitsOpen]);

  useEffect(() => {
    const mounting = !mountedRef.current;
    mountedRef.current = true;
    const before = heldRef.current;
    const settled = settleBorrows(before, open, {
      camera: mounting ? null : { ...cameraTargetRef.current },
      userDriven: userDrivenCameraRef.current,
      overview: !mounting && open.length > 0 && !userDrivenCameraRef.current && focusedSlug === null && restsOnOverview(),
      gesture: cameraGestureRevisionRef.current,
      folder: dataSourceKey,
    });
    heldRef.current = settled.held;
    // A selection that ended with this change owes no way back of its own: the camera is the view's now.
    if (focusedSlug === null && (settled.back !== null || settled.held.length > before.length || mapLensKind === "path")) {
      selectionCameraRef.current = null;
      focusLeashPxRef.current = null;
    }
    if (before.length === 0 && settled.held.length > 0) takenWithIndexRef.current = indexExpanded;
    if (settled.back !== null) giveBack(settled.back);

    function restsOnOverview(): boolean {
      const tokens = readOntologyMapTokensOrNull();
      const world = worldRef.current;
      const { width, height } = viewportRef.current;
      if (!tokens || !world || width <= 0 || height <= 0) return false;
      const bounds = overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current);
      return sameCameraTarget(cameraTargetRef.current, computeOverviewCameraTarget(bounds, width, height, cameraTokens(tokens), world.nodes.length, dialOverviewFit(world)));
    }
    function giveBack(place: BorrowedPlace) {
      if (domeRuntimeRef.current?.active || realmTransitionRef.current.phase !== "idle") return;
      if (place.camera === null || place.overview) {
        runOverviewFit();
        return;
      }
      const tokens = readOntologyMapTokensOrNull();
      if (!tokens) return;
      cameraTargetRef.current = place.camera;
      userDrivenCameraRef.current = place.userDriven;
      dampingRef.current = tokens.cameraDampingDefault;
      cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
      lastActiveMsRef.current = performance.now();
      returnedRef.current = { camera: place.camera, indexExpanded: takenWithIndexRef.current };
      // The frame leaves a camera the person set to its spring, so without motion it is put there here.
      if (reducedMotionRef.current) cameraRef.current = axesAt(place.camera);
      beginCameraTween(place.camera);
    }
  }, [beginCameraTween, cameraAngularFreqRef, cameraGestureRevisionRef, cameraRef, cameraTargetRef, cameraTokens, clusteredIdsRef, dampingRef, dataSourceKey, domeRuntimeRef, expandedParentsRef, focusLeashPxRef, focusedSlug, indexExpanded, lastActiveMsRef, mapLensKind, open, overviewFitRef, realmTransitionRef, reducedMotionRef, runOverviewFit, selectionCameraRef, userDrivenCameraRef, viewportRef, worldRef]);

  useEffect(() => {
    // Skipped while both tokens still equal their mount-time values: the initial snap already framed the map.
    const initial = initialFitTokensRef.current;
    if (relayoutToken === initial.relayout && fitViewToken === initial.fitView) return;
    heldRef.current = letBorrowsGo(heldRef.current);
    runOverviewFit();
  }, [relayoutToken, fitViewToken, runOverviewFit, initialFitTokensRef]);

  const roomSeenRef = useRef(roomFitToken);
  const indexExpandedRef = useRef(indexExpanded);
  useEffect(() => {
    indexExpandedRef.current = indexExpanded;
  }, [indexExpanded]);
  useEffect(() => {
    if (roomFitToken === roomSeenRef.current) return;
    roomSeenRef.current = roomFitToken;
    // The person's own view stays where they put it, whatever opens or folds beside the map.
    if (userDrivenCameraRef.current) return;
    const returned = returnedRef.current;
    if (returned && returned.indexExpanded === indexExpandedRef.current && sameCameraTarget(returned.camera, cameraTargetRef.current)) return;
    if (heldRef.current.length > 0) {
      // Before a lens has ranked anything it shows the map it opened on.
      runSpotlightFitRef.current?.();
      if (!heldRef.current.at(-1)!.overview || !sameCameraTarget(heldRef.current.at(-1)!.camera ?? cameraTargetRef.current, cameraTargetRef.current)) return;
    }
    runOverviewFit();
  }, [cameraTargetRef, roomFitToken, runOverviewFit, runSpotlightFitRef, userDrivenCameraRef]);

  /*
   * A path stays whole in the free map while a panel opens or closes beside it, unless the person
   * moved the map. The first fit on the change finds the panel still fading in; the chrome watch it
   * arms calls again when the panel stands.
   */
  const pathOpen = mapLensKind === "path";
  useEffect(() => {
    if (!pathOpen) return undefined;
    const keepWhole = () => {
      if (!userDrivenCameraRef.current) runSpotlightFitRef.current?.();
    };
    onSideInsetsChangeRef.current = keepWhole;
    return () => {
      onSideInsetsChangeRef.current = null;
    };
  }, [onSideInsetsChangeRef, pathOpen, runSpotlightFitRef, userDrivenCameraRef]);
  const inspectedRef = useRef(inspecting);
  useEffect(() => {
    if (inspectedRef.current === inspecting) return;
    inspectedRef.current = inspecting;
    onSideInsetsChangeRef.current?.();
  }, [inspecting, onSideInsetsChangeRef]);

  /** The person showed the whole map with a key, as the Fit button does. */
  return useMemo(() => ({
    letGo: () => {
      heldRef.current = letBorrowsGo(heldRef.current);
    },
  }), []);
}
