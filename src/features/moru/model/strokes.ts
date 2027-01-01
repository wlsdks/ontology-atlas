/** So often the pointer turns within so long a time, and it strokes him. */
const TURNS = 3;
const WITHIN_MS = 3_000;
/** A hand that holds still trembles by less. */
const LEAST_WAY_PX = 6;

export interface Strokes {
  /** The pointer is over him at `x`. True once it has stroked him, and then it begins anew. */
  areOver: (x: number, nowMs: number) => boolean;
  end: () => void;
}

/** Tells a pointer that strokes him from one that goes past or comes to press him. */
export function createStrokes(): Strokes {
  let furthest: number | null = null;
  let way = 0;
  let turnedAt: number[] = [];
  const end = () => {
    furthest = null;
    way = 0;
    turnedAt = [];
  };
  return {
    end,
    areOver(x, nowMs) {
      furthest ??= x;
      const moved = x - furthest;
      if (way !== 0 && moved * way > 0) {
        furthest = x;
      } else if (Math.abs(moved) >= LEAST_WAY_PX) {
        if (way !== 0) turnedAt.push(nowMs);
        way = Math.sign(moved);
        furthest = x;
      }
      turnedAt = turnedAt.filter((at) => nowMs - at < WITHIN_MS);
      if (turnedAt.length < TURNS) return false;
      end();
      return true;
    },
  };
}
