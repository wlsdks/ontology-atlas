import { useInsertionEffect, useRef, useState, type RefObject } from "react";

import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { FlatCamera, NeuralCamera } from "@/shared/lib/navigation/last-place";

import { leftCanvasViewOf, type LeftCanvasView } from "./left-view";

/**
 * The free cameras a reopened map stands on, flat and Neural, until the person moves the map or
 * presses Fit. While one is held, every automatic fit of its view (the first frame, the progressive
 * map's refits, a Fit token the page raised, Neural's first fit, a deselect) lands on it instead of
 * the overview, so the map never shows the overview first and then jumps.
 */
export interface HeldMapCamera {
  flat: FlatCamera | null;
  neural: NeuralCamera | null;
}

/** The held camera of the view drawn (`neural` while the dome is wanted), as a camera target. */
export function heldTargetOf(held: HeldMapCamera | null, neural: boolean): CameraTarget | null {
  const camera = neural ? held?.neural : held?.flat;
  return camera ? { tx: camera.x, ty: camera.y, tscale: camera.scale } : null;
}

/** `held` without the view drawn: the person moved it, pressed Fit, or it showed nothing. */
export function withoutHeldView(held: HeldMapCamera | null, neural: boolean): HeldMapCamera | null {
  if (!held) return null;
  const rest = neural ? { ...held, neural: null } : { ...held, flat: null };
  return rest.flat || rest.neural ? rest : null;
}

/** The loop's door to the held camera: read it for the view drawn, or let it go. */
export interface HeldCameraSeam {
  /** The held camera of the view drawn as a target, or null when none is held. */
  target(): CameraTarget | null;
  /** Neural's held camera with its turn and tilt, or null. */
  neural(): NeuralCamera | null;
  /** Lets the view drawn go: the person moved it, or it showed nothing. */
  letGo(): void;
  /** How the person left this map for another screen, until they move it or select anew; null while a held camera stands. */
  left(): LeftCanvasView | null;
  forgetLeft(): void;
}

/**
 * Holds the page's cameras for the loop. A new value from the page replaces the held one (the page
 * let a view go after Fit); a let-go here holds until then, so a render in between cannot bring a
 * camera back the person already moved away from.
 */
export function useHeldCamera(held: HeldMapCamera | null, view3dRef: RefObject<boolean>, dataSourceKey: string | null, slug: string | null): HeldCameraSeam {
  const heldRef = useRef(held);
  /** Undefined until the folder is named: the first answer is the one that counts. */
  const leftRef = useRef<LeftCanvasView | null | undefined>(undefined);
  useInsertionEffect(() => {
    heldRef.current = held;
  }, [held]);
  useInsertionEffect(() => {
    if (dataSourceKey !== null && leftRef.current === undefined) leftRef.current = leftCanvasViewOf(dataSourceKey, view3dRef.current ? "neural" : "flat", slug);
    if (leftRef.current && leftRef.current.slug !== slug) leftRef.current = null;
  }, [dataSourceKey, slug, view3dRef]);
  const [seam] = useState<HeldCameraSeam>(() => ({
    target: () => heldTargetOf(heldRef.current, view3dRef.current),
    neural: () => heldRef.current?.neural ?? null,
    letGo: () => {
      heldRef.current = withoutHeldView(heldRef.current, view3dRef.current);
      leftRef.current = null;
    },
    left: () => (heldTargetOf(heldRef.current, view3dRef.current) === null ? leftRef.current ?? null : null),
    forgetLeft: () => {
      leftRef.current = null;
    },
  }));
  return seam;
}
