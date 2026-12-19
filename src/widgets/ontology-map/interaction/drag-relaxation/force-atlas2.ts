/**
 * One ForceAtlas2 iteration over typed rows, after Jacomy et al., "ForceAtlas2, a Continuous Graph
 * Layout Algorithm" (2014), and this repository's `map-layout` crate. Every pair repels exactly: at
 * the size `bounded-scope.ts` allows, a quadtree costs more than it saves.
 */
// Adapted from https://github.com/graphology/graphology/tree/master/src/layout-forceatlas2 (MIT, © Guillaume Plique)

export interface RelaxationRows {
  count: number;
  x: Float64Array;
  y: Float64Array;
  /** 1 plus the springs on the row. */
  mass: Float64Array;
  /** This iteration's force and the one before it, whose difference slows a body that swings. */
  forceX: Float64Array;
  forceY: Float64Array;
  lastForceX: Float64Array;
  lastForceY: Float64Array;
  /** Row pairs, the row asked for first before the other; the first one's mass weakens the pull. */
  springs: Int32Array;
  springCount: number;
  /** The row under the hand, which pushes and pulls but never moves; -1 for none. */
  heldRow: number;
}

/** Strong gravity clumps the domains and a fast step shakes the seeded arrangement. */
const GRAVITY = 0.5;
const REPULSION = 40;
const SLOW_DOWN = 20;
const MAX_FORCE = 10;
/** Every body counts as a disc of radius 1, so a spring stops pulling two radii apart. */
const TOUCHING = 2;

export function createRelaxationRows(capacity: number): RelaxationRows {
  const column = () => new Float64Array(capacity);
  return {
    count: 0, x: column(), y: column(), mass: column(), forceX: column(), forceY: column(), lastForceX: column(), lastForceY: column(),
    springs: new Int32Array(capacity * 4), springCount: 0, heldRow: -1,
  };
}

/** Starts a tick at rest: the first iteration has no force before it. */
export function clearForces(rows: RelaxationRows): void {
  rows.forceX.fill(0, 0, rows.count);
  rows.forceY.fill(0, 0, rows.count);
}

/** O(count² + springs). Allocates nothing. */
export function relaxOnce(rows: RelaxationRows): void {
  const { count } = rows;
  // The force of the last iteration becomes `lastForce`; its array is written over.
  const { forceX: lastX, forceY: lastY, lastForceX: fx, lastForceY: fy } = rows;
  rows.forceX = fx;
  rows.forceY = fy;
  rows.lastForceX = lastX;
  rows.lastForceY = lastY;
  pullToCentre(rows);
  repel(rows);
  pullSprings(rows);
  for (let row = 0; row < count; row += 1) if (row !== rows.heldRow) move(rows, row);
}

/** Gravity pulls with a body's mass, whatever the distance. */
function pullToCentre({ count, x, y, mass, forceX, forceY }: RelaxationRows): void {
  for (let row = 0; row < count; row += 1) {
    const distance = Math.sqrt(x[row] * x[row] + y[row] * y[row]);
    const pull = distance > 0 ? (GRAVITY * mass[row]) / distance : 0;
    forceX[row] = -x[row] * pull;
    forceY[row] = -y[row] * pull;
  }
}

function repel({ count, x, y, mass, forceX, forceY }: RelaxationRows): void {
  for (let a = 1; a < count; a += 1) {
    const ax = x[a];
    const ay = y[a];
    const strength = REPULSION * mass[a];
    let sumX = 0;
    let sumY = 0;
    for (let b = 0; b < a; b += 1) {
      let dx = ax - x[b];
      const dy = ay - y[b];
      let squared = dx * dx + dy * dy;
      if (squared === 0) {
        // Two bodies on one point have no direction to part in: the later row goes right.
        dx = 1;
        squared = 1;
      }
      const push = (strength * mass[b]) / squared;
      sumX += dx * push;
      sumY += dy * push;
      forceX[b] -= dx * push;
      forceY[b] -= dy * push;
    }
    forceX[a] += sumX;
    forceY[a] += sumY;
  }
}

/** A body of many springs is pulled less by each ("dissuade hubs"), evened out by the mean mass. */
function pullSprings({ count, x, y, mass, forceX, forceY, springs, springCount }: RelaxationRows): void {
  const meanMass = 1 + (2 * springCount) / count;
  for (let at = 0; at < springCount * 2; at += 2) {
    const a = springs[at];
    const b = springs[at + 1];
    const dx = x[a] - x[b];
    const dy = y[a] - y[b];
    if (dx * dx + dy * dy <= TOUCHING * TOUCHING) continue;
    const pull = meanMass / mass[a];
    forceX[a] -= dx * pull;
    forceY[a] -= dy * pull;
    forceX[b] += dx * pull;
    forceY[b] += dy * pull;
  }
}

/** The steadier a body's force (traction) against its change (swinging), the faster it goes. */
function move({ x, y, mass, forceX, forceY, lastForceX, lastForceY }: RelaxationRows, row: number): void {
  const force = Math.sqrt(forceX[row] * forceX[row] + forceY[row] * forceY[row]);
  if (force > MAX_FORCE) {
    forceX[row] *= MAX_FORCE / force;
    forceY[row] *= MAX_FORCE / force;
  }
  const fx = forceX[row];
  const fy = forceY[row];
  const turnX = lastForceX[row] - fx;
  const turnY = lastForceY[row] - fy;
  const alongX = lastForceX[row] + fx;
  const alongY = lastForceY[row] + fy;
  const swinging = mass[row] * Math.sqrt(turnX * turnX + turnY * turnY);
  const traction = Math.sqrt(alongX * alongX + alongY * alongY) / 2;
  const speed = (0.1 * Math.log(1 + traction)) / (1 + Math.sqrt(swinging)) / SLOW_DOWN;
  x[row] += fx * speed;
  y[row] += fy * speed;
}
