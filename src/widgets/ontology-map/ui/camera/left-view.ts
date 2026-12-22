import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { readArrivalMemory, writeArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

import type { BoardSelectionMove, KeptHexCamera } from "../../model/board/hex-camera";
import type { HexCamera as Camera } from "../../morph/hex-marks";
import type { SelectionCamera } from "../../model/camera/flat-selection-camera";
import type { DomeRuntime } from "../../model/dome-view/runtime";

/**
 * How one folder's map stood when the person went to another screen: coming back in the same run
 * finds the camera there at once, the selection included, with nothing replayed. Only the last map
 * view of a folder is kept; what a relaunch reopens is the folder's stored place (`last-place`).
 */
export interface LeftCanvasView {
  view: "flat" | "neural";
  slug: string | null;
  /** What the picture was fitted to: a camera no hand moved fits only the same room and the same folder. */
  fitted: { width: number; height: number; concepts: number };
  camera: CameraTarget;
  /** The person moved the camera, so it stands whatever the room is by now. */
  userDriven: boolean;
  /** The view the selection moved from and settled on; `untouched` while the person had not moved it since. */
  selection: { memory: SelectionCamera; untouched: boolean } | null;
  leash: { x: number; y: number } | null;
  /** Neural's turn and tilt, and the step it took off the panel. */
  dome: { yaw: number; pitch: number; nudgeReturn: DomeRuntime["nudgeReturn"] } | null;
}

/** How the hex board was left, in px of a board `size` large; `kept` says the same against the board's rest, for any other size. */
export interface LeftBoardView {
  view: "hex";
  slug: string | null;
  size: { w: number; h: number };
  camera: Camera;
  kept: KeptHexCamera;
  selection: BoardSelectionMove | null;
}

export type LeftView = LeftCanvasView | LeftBoardView;

const keyOf = (dataSourceKey: string) => `ontology-map:left-view:${dataSourceKey}`;

/** Keeps how the folder's map was left; null forgets it. */
export function keepLeftView(dataSourceKey: string, left: LeftView | null): void {
  writeArrivalMemory(keyOf(dataSourceKey), left);
}

/** How the folder's `view` was left, when it still holds `slug`: another concept asked for frames itself. */
export function leftCanvasViewOf(dataSourceKey: string, view: LeftCanvasView["view"], slug: string | null): LeftCanvasView | null {
  const left = readArrivalMemory<LeftView | null>(keyOf(dataSourceKey));
  return left && left.view !== "hex" && left.view === view && left.slug === slug ? left : null;
}

export function leftBoardViewOf(dataSourceKey: string, slug: string | null): LeftBoardView | null {
  const left = readArrivalMemory<LeftView | null>(keyOf(dataSourceKey));
  return left && left.view === "hex" && left.slug === slug ? left : null;
}

/** Whether `left` still shows what it showed, now that `now` is what a fit would answer to. */
export function leftViewStands(left: LeftCanvasView, now: LeftCanvasView["fitted"]): boolean {
  const { width, height, concepts } = left.fitted;
  return left.userDriven || (width === now.width && height === now.height && concepts === now.concepts);
}
