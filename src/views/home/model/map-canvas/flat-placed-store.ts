/** Up to 2.17.5 the value was a record of ring positions, so any value counts as placed. */
const PLACED_PREFIX = "atlas.map.flat-rings.v1:";
const PLACED = "1";

export function readFlatPlaced(vaultIdentity: string): boolean {
  try {
    return window.localStorage.getItem(PLACED_PREFIX + vaultIdentity) !== null;
  } catch {
    return false;
  }
}

export function writeFlatPlaced(vaultIdentity: string): void {
  try {
    if (window.localStorage.getItem(PLACED_PREFIX + vaultIdentity) !== PLACED) {
      window.localStorage.setItem(PLACED_PREFIX + vaultIdentity, PLACED);
    }
  } catch {
    return;
  }
}
