/**
 * A panel comes in over the map or leaves it while the canvas keeps its size, so no resize tells the
 * map. The page says it once, after its layout already holds the new room, and the camera travels
 * there for as long as the panel does.
 */
export interface MapRoomMove {
  durationMs: number;
  /** How much of the map's right side the panel takes from now, less what it took before. */
  takesFromRight: number;
}

const listeners = new Set<(move: MapRoomMove) => void>();

export function tellMapRoomMoves(move: MapRoomMove): void {
  listeners.forEach((listener) => listener(move));
}

export function onMapRoomMoves(listener: (move: MapRoomMove) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
