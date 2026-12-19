import { useCallback, useMemo } from "react";
import { useLocalVaultState } from "@/entities/vault-session";
import type { HexPlacementRecord } from "@/shared/lib/open-vault/view-layout/hex-layout-wire";
import { readStoredJson, readStoredText, writeStoredText } from "@/shared/lib/preferences/preference-storage/browser-storage";

/**
 * Keyed by the exact vault identity (`useVaultIdentityScope`) so no two folders share a board.
 * View state, never meaning: losing the key only lays the board out afresh, deterministically.
 */
const PLACEMENT_PREFIX = "atlas.map.hex-board.v1:";

export function readHexPlacement(vaultIdentity: string): HexPlacementRecord | null {
  const parsed = readStoredJson(PLACEMENT_PREFIX + vaultIdentity) as HexPlacementRecord | null | undefined;
  return parsed && parsed.version === 1 && parsed.seeds && parsed.cells ? parsed : null;
}

export function writeHexPlacement(vaultIdentity: string, record: HexPlacementRecord): void {
  // A private window or a full store: the board still draws, unremembered.
  const next = JSON.stringify(record);
  if (readStoredText(PLACEMENT_PREFIX + vaultIdentity) !== next) {
    writeStoredText(PLACEMENT_PREFIX + vaultIdentity, next);
  }
}

const forgetPlacement = () => {};

/**
 * The board's remembered placement and its writer. The read-only example keeps none: it lays out
 * afresh each time and leaves no key on the computer.
 */
export function useHexPlacement(vaultIdentity: string): {
  placement: HexPlacementRecord | null;
  onPlacement: (record: HexPlacementRecord) => void;
} {
  const { example } = useLocalVaultState("example");
  const placement = useMemo(
    () => (example || typeof window === "undefined" ? null : readHexPlacement(vaultIdentity)),
    [example, vaultIdentity],
  );
  const remember = useCallback((record: HexPlacementRecord) => writeHexPlacement(vaultIdentity, record), [vaultIdentity]);
  return { placement, onPlacement: example ? forgetPlacement : remember };
}
