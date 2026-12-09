/** The light walks at most this many relations per loop; the loop's keyframes are timed for it. */
export const LIGHT_TOUR_HOPS = 4;

/**
 * The light's round, as node indexes along tree edges: in from one first-ring branch, through the
 * hub, and out along the deepest other branch. Without a hub it runs down one branch.
 * O(hops × children per step).
 */
export function lightTour(hub: number | null, children: readonly (readonly number[])[], firstRing: readonly number[]): number[] {
  /* Bounded: a damaged tree whose children loop back must still end the walk. */
  const deepest = (start: number): number[] => {
    const path = [start];
    let at = start;
    while (children[at].length > 0 && path.length <= LIGHT_TOUR_HOPS) {
      at = children[at].reduce((best, child) => (children[child].length > children[best].length ? child : best));
      path.push(at);
    }
    return path;
  };
  if (hub === null) {
    const branch = firstRing.find((index) => children[index].length > 0) ?? firstRing[0];
    return branch === undefined ? [] : deepest(branch).slice(0, LIGHT_TOUR_HOPS + 1);
  }
  const branches = children[hub];
  if (branches.length === 0) return [];
  const out = branches.reduce((best, child) => (children[child].length > children[best].length ? child : best));
  const outward = [hub, ...deepest(out)];
  const inward = branches.find((child) => child !== out);
  const tour = inward === undefined ? outward : [inward, ...outward];
  return tour.slice(0, LIGHT_TOUR_HOPS + 1);
}
