import type { CameraAxes, CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { CameraTween } from "./camera-easing";

/**
 * Where a zoom key aims the camera: the middle of the view on screen. A move still running keeps the
 * place it was going to and only changes its scale, so zooming never drops the selection the map follows.
 */
export function keyboardZoomTarget(camera: CameraAxes, running: CameraTween | null, scale: number): CameraTarget {
  return running === null
    ? { tx: camera.x.value, ty: camera.y.value, tscale: scale }
    : { tx: running.target.x, ty: running.target.y, tscale: scale };
}
