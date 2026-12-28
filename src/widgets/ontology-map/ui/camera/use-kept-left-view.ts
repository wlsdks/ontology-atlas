import { useLayoutEffect, type RefObject } from "react";

import { useLatestRef } from "@/shared/lib/use-latest-ref";
import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { isMapLayoutMorphArmed } from "@/shared/lib/map-canvas/map-layout-morph-store";

import { untouched, type SelectionCamera } from "../../model/camera/flat-selection-camera";
import { leftDomeOf } from "../../model/dome-view/left-dome";
import type { DomeRuntime } from "../../model/dome-view/runtime";
import type { RealmRuntimeData } from "../world/realm/topology-realm-runtime";
import type { TopologyWorld } from "../world/topology-world";
import { headingOf } from "../input/free-camera-report";
import { keepLeftView } from "./left-view";

interface Dependencies {
  dataSourceKey: string | null;
  view3dRef: RefObject<boolean>;
  focusedSlugRef: RefObject<string | null>;
  viewportRef: RefObject<{ width: number; height: number }>;
  worldRef: RefObject<TopologyWorld | null>;
  cameraTargetRef: RefObject<CameraTarget>;
  overviewScaleRef: RefObject<number>;
  userDrivenCameraRef: RefObject<boolean>;
  selectionCameraRef: RefObject<SelectionCamera | null>;
  cameraGestureRevisionRef: RefObject<number>;
  focusLeashPxRef: RefObject<{ x: number; y: number } | null>;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  hasInitializedRef: RefObject<boolean>;
  realmDataRef: RefObject<RealmRuntimeData | null>;
  talkReachRef: RefObject<number>;
}

/**
 * Keeps how the map stood when the person leaves its screen. A switch to another view is not a
 * leaving: it carries the picture across itself, so what was kept is forgotten. An opened branch
 * frames itself on every arrival, so its camera is not kept either.
 */
export function useKeptLeftView(dependencies: Dependencies): void {
  const latest = useLatestRef(dependencies);
  useLayoutEffect(() => {
    const kept = latest;
    return () => {
      const d = kept.current;
      if (d.dataSourceKey === null || !d.hasInitializedRef.current || d.worldRef.current === null) return;
      if (isMapLayoutMorphArmed() || d.realmDataRef.current !== null) {
        keepLeftView(d.dataSourceKey, null);
        return;
      }
      const camera = { ...d.cameraTargetRef.current };
      const memory = d.selectionCameraRef.current;
      const dome = d.view3dRef.current ? d.domeRuntimeRef.current : null;
      keepLeftView(d.dataSourceKey, {
        view: d.view3dRef.current ? "neural" : "flat",
        slug: d.focusedSlugRef.current,
        fitted: { ...d.viewportRef.current, talk: d.talkReachRef.current, concepts: d.worldRef.current.nodes.length },
        camera,
        overviewScale: d.overviewScaleRef.current,
        userDriven: d.userDrivenCameraRef.current,
        selection: memory && { memory, untouched: untouched(memory, camera, d.cameraGestureRevisionRef.current) },
        leash: d.focusLeashPxRef.current,
        dome: dome && leftDomeOf(dome, headingOf(dome)),
      });
    };
  }, [latest]);
}
