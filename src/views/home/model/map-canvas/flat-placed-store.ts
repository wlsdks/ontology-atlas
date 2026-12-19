import { readStoredText, writeStoredText } from "@/shared/lib/preferences/preference-storage/browser-storage";

/** Up to 2.17.5 the value was a record of ring positions, so any value counts as placed. */
const PLACED_PREFIX = "atlas.map.flat-rings.v1:";
const PLACED = "1";

export function readFlatPlaced(vaultIdentity: string): boolean {
  return readStoredText(PLACED_PREFIX + vaultIdentity) !== null;
}

export function writeFlatPlaced(vaultIdentity: string): void {
  if (readStoredText(PLACED_PREFIX + vaultIdentity) !== PLACED) {
    writeStoredText(PLACED_PREFIX + vaultIdentity, PLACED);
  }
}
