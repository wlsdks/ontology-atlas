/**
 * Where a map stands, in one shape for Flat, Hex and Neural. Each reader runs inside the page, so
 * it may name nothing outside its own body.
 */

export interface MapPose {
  /** Camera centre in world units; `x * scale` is pixels. */
  x: number;
  y: number;
  /** Pixels per world unit. */
  scale: number;
  /** Neural's grip angles in radians; 0 where the map has no dome. */
  yaw: number;
  pitch: number;
  /** What the map says the hand holds; `null` where the map does not say. */
  holds: "node" | "pan" | "idle" | null;
  /** The concept in the hand while `holds` is `node`. */
  heldNode?: string | null;
  /** Drawn centre of each visible concept, canvas CSS pixels. */
  nodes: Readonly<Record<string, readonly [number, number]>>;
}

export type MapAxis = "x" | "y" | "scale" | "yaw" | "pitch";

export const MAP_AXES: readonly MapAxis[] = ["x", "y", "scale", "yaw", "pitch"];

export type PoseReader = () => MapPose | null;

/** Flat and Neural, from the `?e2e=1` probe. */
export const readAtlasMapPose: PoseReader = () => {
  type Probe = NonNullable<Window["__atlasMap"]> & { dome?: () => { yaw: number; pitch: number } | null };
  const probe = window.__atlasMap as Probe | undefined;
  const camera = probe?.camera();
  if (!probe || !camera) return null;
  const dome = probe.dome?.() ?? null;
  const held = probe.interaction?.();
  return {
    x: camera.x,
    y: camera.y,
    scale: camera.scale,
    yaw: dome?.yaw ?? 0,
    pitch: dome?.pitch ?? 0,
    holds: held?.kind ?? null,
    heldNode: held?.nodeId ?? null,
    nodes: Object.fromEntries(probe.nodes().filter((node) => !node.hidden).map((node) => [node.id, [node.x, node.y] as const])),
  };
};

/** Hex, from the figures its canvas publishes with each drawn frame; offsets are whole pixels. */
export const readHexBoardPose: PoseReader = () => {
  const drawn = document.querySelector<HTMLCanvasElement>('[data-testid="hex-board-map"] canvas')?.dataset.frame;
  if (!drawn) return null;
  const { offset, R: cellPx } = JSON.parse(drawn) as { offset: [number, number]; R: number };
  return { x: -offset[0] / cellPx, y: -offset[1] / cellPx, scale: cellPx, yaw: 0, pitch: 0, holds: null, nodes: {} };
};

/** How far one axis went, in the hand's units: pixels for x and y, log zoom for scale, radians for the dome. */
export function axisChange(from: MapPose, to: MapPose, axis: MapAxis): number {
  if (axis === "x" || axis === "y") return (to[axis] - from[axis]) * to.scale;
  if (axis === "scale") return Math.log(to.scale / from.scale);
  return to[axis] - from[axis];
}
