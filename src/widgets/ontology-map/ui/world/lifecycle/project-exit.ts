import type { TopologyWorld } from "../topology-world";

/**
 * The concepts of a drawn world that are fading out because their project left the folder, keyed by
 * the world. The world itself is replaced only once they are gone, so the others hold their places.
 */
const leaving = new WeakMap<TopologyWorld, ReadonlySet<string>>();

const projectsOf = (world: TopologyWorld) => world.nodes.filter(({ kind }) => kind === "project");

/**
 * Starts fading out what `next` no longer holds when a project of several left the folder, and says
 * whether anything fades. A concept that left on its own goes with the swap, as in a folder of one
 * project. O(concepts).
 */
export function startProjectExit(drawn: TopologyWorld, next: TopologyWorld): boolean {
  const projects = projectsOf(drawn);
  const gone = projects.filter(({ id }) => !next.nodeById.has(id));
  // Every project replaced at once is another reading of the folder, not one project taken out of it.
  if (projects.length < 2 || gone.length === 0 || gone.length === projects.length) return false;
  leaving.set(drawn, new Set(drawn.nodes.flatMap(({ id }) => (next.nodeById.has(id) ? [] : [id]))));
  return true;
}

/** The world stays drawn after all, so its concepts come back to full ink from where they stand. */
export function endProjectExit(world: TopologyWorld | null): void {
  if (world) leaving.delete(world);
}

export function isLeaving(world: TopologyWorld, id: string): boolean {
  return leaving.get(world)?.has(id) === true;
}
