import type { RefObject } from "react";

import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { FlatCamera, NeuralCamera } from "@/shared/lib/navigation/last-place";
import { clampDomePitch, projectOrbitLanding } from "../../model/dome-view/camera/orbit";
import type { DomeRuntime } from "../../model/dome-view/runtime";
import type { HeldCameraSeam } from "../camera/held-camera";

export type FreeCameraMove = (view: "flat" | "neural", camera: FlatCamera | NeuralCamera | null, settled: boolean) => void;

interface Sources {
  cameraTargetRef: RefObject<CameraTarget>;
  cameraGestureRevisionRef: RefObject<number>;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  heldCamera: HeldCameraSeam;
  onFreeCameraMoveRef: RefObject<FreeCameraMove | undefined>;
}

/** Where a dome is heading: the landing a release aims at, the pose the drag commands, or the end of a turn the map makes itself. */
export function headingOf(dome: DomeRuntime): { yaw: number; pitch: number } {
  if (dome.orbiting) return { yaw: dome.yawTarget, pitch: clampDomePitch(dome.pitchTarget) };
  if (dome.poseTween) return { yaw: dome.poseTween.targetYaw, pitch: dome.poseTween.targetPitch };
  return {
    yaw: dome.yawSnap ?? projectOrbitLanding(dome.yaw, dome.yawVel),
    pitch: clampDomePitch(projectOrbitLanding(dome.pitch, dome.pitchVel)),
  };
}

/**
 * Called after every input the map handles: reports the free camera when the person moved it,
 * where it is heading rather than where it is drawn, and lets a reopened camera of that view go.
 * A pan or zoom advances the gesture count; a turn of the dome changes its commanded pose or its
 * release momentum. A release (`settled`) after a pointer moved the camera reports it once more,
 * settled, so a caller waiting out the drag can send it at once; a wheel or a key leaves no drag to
 * release, so a later press of a concept sends nothing for it.
 */
export function createFreeCameraReport({ cameraTargetRef, cameraGestureRevisionRef, domeRuntimeRef, heldCamera, onFreeCameraMoveRef }: Sources) {
  let revision = cameraGestureRevisionRef.current;
  let pose = "";
  let dragging = false;
  return (settled: boolean, pointer = false) => {
    const dome = domeRuntimeRef.current;
    const neural = dome !== null && dome.active;
    const nextPose = neural ? `${dome.yawTarget}:${dome.pitchTarget}:${dome.yawVel}:${dome.pitchVel}:${dome.yawSnap}` : "";
    const moved = cameraGestureRevisionRef.current !== revision || nextPose !== pose;
    revision = cameraGestureRevisionRef.current;
    pose = nextPose;
    if (!moved && !(settled && dragging)) return;
    dragging = pointer && !settled;
    heldCamera.letGo();
    const target = cameraTargetRef.current;
    const flat = { x: target.tx, y: target.ty, scale: target.tscale };
    onFreeCameraMoveRef.current?.(neural ? "neural" : "flat", neural ? { ...flat, ...headingOf(dome) } : flat, settled);
  };
}
